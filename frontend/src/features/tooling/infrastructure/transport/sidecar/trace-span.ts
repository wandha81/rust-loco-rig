import "server-only";

import { context, SpanKind, SpanStatusCode, trace, type Context, type Span, type Tracer } from "@opentelemetry/api";
import { W3CTraceContextPropagator } from "@opentelemetry/core";

/**
 * Trace-only building block; the client uses it only when explicitly given a tracer.
 * Callers must supply a trusted parent. Only traceparent is passed to the callback;
 * baggage and tracestate are never propagated by this helper.
 */
export async function withSidecarClientSpan<T>(input: {
  tracer: Tracer;
  parent?: Context;
  method: "GET" | "POST";
  path: "/v1/health" | "/v1/ready" | "/v1/execute";
  /** Original transport context used if instrumentation cannot start. */
  fallbackTraceparent?: string;
  call: (traceparent: string) => Promise<T>;
}): Promise<T> {
  if ((input.method !== "GET" && input.method !== "POST")
    || !["/v1/health", "/v1/ready", "/v1/execute"].includes(input.path)) {
    throw new TypeError("Invalid sidecar trace operation.");
  }
  const parent = input.parent ?? context.active();
  let span: Span | undefined;
  let traceparent: string | undefined;
  try {
    span = input.tracer.startSpan(`${input.method} ${input.path}`, {
      kind: SpanKind.CLIENT,
      attributes: { "http.request.method": input.method, "url.path": input.path },
    }, parent);
    const carrier: Record<string, string> = {};
    new W3CTraceContextPropagator().inject(trace.setSpan(parent, span), carrier, {
      set(target, key, value) { target[key] = String(value); },
    });
    traceparent = carrier.traceparent;
    if (!traceparent) throw new Error("No valid span context.");
  } catch {
    try { span?.end(); } catch { /* instrumentation never replaces the request */ }
    if (input.fallbackTraceparent !== undefined) return input.call(input.fallbackTraceparent);
    throw new Error("Sidecar tracing has no valid span context.");
  }

  try {
    return await input.call(traceparent);
  } catch (error) {
    // Do not attach the exception or its message: either can contain secrets.
    try { span.setStatus({ code: SpanStatusCode.ERROR }); } catch { /* preserve the original error */ }
    throw error;
  } finally {
    try { span.end(); } catch { /* telemetry must not change the request outcome */ }
  }
}
