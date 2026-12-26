from __future__ import annotations

from helpers import call, make_config, request_body, signed_headers, verify_response
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from opentelemetry.sdk.trace.sampling import ALWAYS_ON, ParentBased
from opentelemetry.trace import SpanKind

from app.contract import sha256_b64u
from app.main import create_app


def make_tracer():
    exporter = InMemorySpanExporter()
    provider = TracerProvider(sampler=ParentBased(ALWAYS_ON))
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    return provider, exporter


def test_signed_noop_with_injected_server_span():
    provider, exporter = make_tracer()
    config = make_config()
    app = create_app(config, tracer=provider.get_tracer("rimora.sidecar"))
    request_id = "req-tracing-00000001"
    body = request_body(request_id=request_id, message="SENSITIVE_PAYLOAD_TEXT")
    traceparent = "00-0123456789abcdef0123456789abcdef-0123456789abcdef-01"
    headers = signed_headers(config, method="POST", path="/v1/execute", body=body, request_id=request_id,
                             idempotency_key="idem-trace-1", traceparent=traceparent)
    headers["tracestate"] = "sensitive=secret"
    result = call(app, "POST", "/v1/execute", body=body, headers=headers)
    assert result.status_code == 200
    payload = verify_response(config, result, request_id=request_id, request_hash=sha256_b64u(body))
    assert payload["traceId"] == traceparent.split("-")[1]
    spans = exporter.get_finished_spans()
    assert len(spans) == 1
    span = spans[0]
    assert span.kind == SpanKind.SERVER
    assert f"{span.context.trace_id:032x}" == payload["traceId"]
    assert f"{span.parent.span_id:016x}" == traceparent.split("-")[2]
    assert dict(span.attributes) == {
        "http.request.method": "POST", "url.path": "/v1/execute", "http.response.status_code": 200
    }
    assert "SENSITIVE_PAYLOAD_TEXT" not in str(span.attributes)
    assert not span.events
    provider.shutdown()


def test_unsampled_request_keeps_signed_trace_id_without_exporting():
    provider, exporter = make_tracer()
    config = make_config()
    app = create_app(config, tracer=provider.get_tracer("rimora.sidecar"))
    parent = "00-0123456789abcdef0123456789abcdef-0123456789abcdef-00"
    headers = signed_headers(config, method="GET", path="/v1/health", body=b"", traceparent=parent)
    result = call(app, "GET", "/v1/health", headers=headers)
    assert result.status_code == 200
    assert result.json()["traceId"] == parent.split("-")[1]
    assert not exporter.get_finished_spans()
    provider.shutdown()


def test_rejected_oversize_request_still_has_one_bounded_server_span():
    provider, exporter = make_tracer()
    config = make_config(max_body_bytes=100)
    app = create_app(config, tracer=provider.get_tracer("rimora.sidecar"))
    result = call(app, "POST", "/v1/execute", body=b"x" * 101)
    assert result.status_code == 413
    spans = exporter.get_finished_spans()
    assert len(spans) == 1
    assert spans[0].attributes["http.response.status_code"] == 413
    provider.shutdown()


def test_invalid_traceparent_creates_fresh_consistent_trace_without_payload_capture():
    provider, exporter = make_tracer()
    config = make_config()
    app = create_app(config, tracer=provider.get_tracer("rimora.sidecar"))
    headers = signed_headers(config, method="GET", path="/v1/health", body=b"", traceparent="invalid")
    result = call(app, "GET", "/v1/health", headers=headers)
    assert result.status_code == 200
    span = exporter.get_finished_spans()[0]
    assert result.json()["traceId"] == f"{span.context.trace_id:032x}"
    assert span.parent is None
    provider.shutdown()


def test_tracer_start_failure_preserves_original_signed_response():
    class BrokenTracer:
        def start_span(self, *args, **kwargs):
            raise RuntimeError("SENSITIVE_PAYLOAD_TEXT")

    config = make_config()
    app = create_app(config, tracer=BrokenTracer())
    request_id = "req-broken-tracing-01"
    parent = "00-0123456789abcdef0123456789abcdef-0123456789abcdef-01"
    headers = signed_headers(config, method="GET", path="/v1/health", body=b"", request_id=request_id,
                             traceparent=parent)
    result = call(app, "GET", "/v1/health", headers=headers)
    assert result.status_code == 200
    payload = verify_response(config, result, request_id=request_id, request_hash=sha256_b64u(b""))
    assert payload["traceId"] == parent.split("-")[1]


def test_broken_span_and_diagnostic_sink_do_not_break_signed_response(monkeypatch):
    provider, exporter = make_tracer()

    class BrokenSpan:
        def __init__(self, actual):
            self.actual = actual

        def get_span_context(self):
            return self.actual.get_span_context()

        def set_attribute(self, *_args):
            raise RuntimeError("SYNTHETIC_SECRET")

        def end(self):
            self.actual.end()
            raise RuntimeError("SYNTHETIC_SECRET")

    class BrokenTracer:
        def start_span(self, *args, **kwargs):
            return BrokenSpan(provider.get_tracer("test").start_span(*args, **kwargs))

    def broken_emit(*_args, **_kwargs):
        raise OSError("SYNTHETIC_SECRET")

    monkeypatch.setattr("app.trace_middleware.emit", broken_emit)
    config = make_config()
    app = create_app(config, tracer=BrokenTracer())
    request_id = "req-broken-log-trace-1"
    parent = "00-0123456789abcdef0123456789abcdef-0123456789abcdef-01"
    headers = signed_headers(config, method="GET", path="/v1/health", body=b"", request_id=request_id,
                             traceparent=parent)
    result = call(app, "GET", "/v1/health", headers=headers)
    assert result.status_code == 200
    payload = verify_response(config, result, request_id=request_id, request_hash=sha256_b64u(b""))
    assert payload["traceId"] == parent.split("-")[1]
    spans = exporter.get_finished_spans()
    assert len(spans) == 1
    assert "SYNTHETIC_SECRET" not in str(spans[0].attributes)
    provider.shutdown()


def test_broken_trace_extraction_falls_back_to_untraced_signed_response(monkeypatch):
    def fail_extract(*_args, **_kwargs):
        raise ValueError("SYNTHETIC_SECRET")

    monkeypatch.setattr("app.trace_middleware.TraceContextTextMapPropagator.extract", fail_extract)
    config = make_config()
    app = create_app(config, tracer=object())
    parent = "00-0123456789abcdef0123456789abcdef-0123456789abcdef-01"
    headers = signed_headers(config, method="GET", path="/v1/health", body=b"", traceparent=parent)
    result = call(app, "GET", "/v1/health", headers=headers)
    assert result.status_code == 200
    assert result.json()["traceId"] == parent.split("-")[1]
