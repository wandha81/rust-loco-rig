"""Optional injected tracing seam. No provider, exporter or network is created here."""

from __future__ import annotations

from typing import Any

from opentelemetry import trace
from opentelemetry.context import Context
from opentelemetry.trace import SpanKind, StatusCode
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator

from .telemetry import emit


def _report_instrumentation_failure() -> None:
    """Diagnostics are best effort too; a broken log sink must not break the request."""
    try:
        emit("sidecar.telemetry.failed", errorCode="instrumentation")
    except Exception:
        return  # Logging is already unavailable; do not raise another failure.


class SidecarTraceMiddleware:
    """Emit one bounded server span when a tracer is explicitly injected by a caller."""

    def __init__(self, app: Any, tracer: Any) -> None:
        self.app = app
        self.tracer = tracer

    async def __call__(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return

        # Only accept the W3C parent header; never extract baggage or tracestate.
        headers = dict(scope.get("headers", []))
        raw = headers.get(b"traceparent", b"").decode("ascii", errors="ignore")
        try:
            parent = TraceContextTextMapPropagator().extract({"traceparent": raw}, context=Context())
            parent_context = trace.get_current_span(parent).get_span_context()
        except Exception:
            _report_instrumentation_failure()
            await self.app(scope, receive, send)
            return
        method = scope.get("method", "")
        safe_method = method if method in ("GET", "POST") else "HTTP"
        path = scope.get("path", "")
        safe_path = path if path in ("/v1/health", "/v1/ready", "/v1/execute") else "/unknown"
        span = None
        try:
            span = self.tracer.start_span(
                f"{safe_method} {safe_path}",
                context=parent,
                kind=SpanKind.SERVER,
                attributes={"http.request.method": safe_method, "url.path": safe_path},
            )
            span_context = span.get_span_context()
            if not span_context.is_valid:
                raise ValueError("Invalid span context")
            trace_id = f"{span_context.trace_id:032x}"
            span_id = f"{span_context.span_id:016x}"
            scope.setdefault("state", {})["sidecar_trace"] = {
                "trace_id": trace_id,
                "span_id": span_id,
                "parent_span_id": f"{parent_context.span_id:016x}" if parent_context.is_valid else None,
                "traceparent": f"00-{trace_id}-{span_id}-{int(span_context.trace_flags):02x}",
                "tracestate": None,
            }
        except Exception:
            if span is not None:
                try:
                    span.end()
                except Exception:
                    _report_instrumentation_failure()
            await self.app(scope, receive, send)
            return

        async def send_traced(message: dict[str, Any]) -> None:
            if message.get("type") == "http.response.start":
                try:
                    span.set_attribute("http.response.status_code", int(message["status"]))
                    if int(message["status"]) >= 500:
                        span.set_status(StatusCode.ERROR)
                except Exception:
                    _report_instrumentation_failure()
            await send(message)

        try:
            await self.app(scope, receive, send_traced)
        except BaseException:
            try:
                span.set_status(StatusCode.ERROR)
            except Exception:
                _report_instrumentation_failure()
            raise
        finally:
            try:
                span.end()
            except Exception:
                _report_instrumentation_failure()
