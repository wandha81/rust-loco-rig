import { context as otelContext, isSpanContextValid, SpanKind, SpanStatusCode, trace, type Context, type Span, type Tracer } from "@opentelemetry/api";
import { rimoraOtelEnabled } from "@/platform/config/observability";
import type { ProviderCallTracing } from "@/platform/ai/contracts";
import { extractUsage } from "../domain/ai-call-format";

/**
 * Explicit test/integration seam. No SDK, exporter, or global tracer is installed here.
 * The shape lives in the platform AI contracts (WP3); telemetry re-exports it so
 * existing tracer producers (`composeAiTraceSpanInference`) stay compatible.
 */
export type InferenceTracing = ProviderCallTracing;

/**
 * Tracing resolution for provider calls (ADR-0030 D1/D2/D4): an explicit seam always
 * wins (existing tests/integrations unchanged). With no explicit seam and the OTel
 * flag on, fall back to the single registered provider's tracer under the active
 * context. Flag off => undefined => the legacy zero-span behaviour, byte-identical.
 */
export function resolveInferenceTracing(explicit: InferenceTracing | undefined): InferenceTracing | undefined {
  if (explicit) return explicit;
  try {
    if (!rimoraOtelEnabled()) return undefined;
    return { tracer: trace.getTracer("rimora.model-gateway"), parent: otelContext.active() };
  } catch { return undefined; }
}

export function startInferenceTrace(config: InferenceTracing | undefined, provider: string) {
  let span: Span | undefined;
  if (config) {
    try {
      const names: Record<string, string> = { openai: "openai", anthropic: "anthropic", google: "gcp.gen_ai", opencode: "opencode", opencode_payg: "opencode" };
      span = config.tracer.startSpan("chat", {
        kind: SpanKind.CLIENT,
        attributes: { "gen_ai.operation.name": "chat", "gen_ai.provider.name": names[provider] ?? "other" },
      }, config.parent);
    } catch { /* tracing must not alter provider behavior */ }
  }
  let auditObserver: ((callId: string) => void) | undefined;
  try {
    const sc = span?.spanContext();
    const callback = config?.onAuditCorrelation;
    if (sc && isSpanContextValid(sc) && callback) {
      const { traceId, spanId } = sc;
      auditObserver = (callId) => {
        // The observer is observational and never participates in the audit write.
        queueMicrotask(() => {
          try { void Promise.resolve(callback({ traceId, spanId, callId })).catch(() => {}); } catch { /* ignored */ }
        });
      };
    }
  } catch { /* invalid or failing span context: no correlation */ }
  return {
    auditObserver,
    usage(body: unknown) {
      if (!span) return;
      try {
        const usage = extractUsage(provider, body);
        if (usage.inputTokens !== null && Number.isSafeInteger(usage.inputTokens)) span.setAttribute("gen_ai.usage.input_tokens", usage.inputTokens);
        if (usage.outputTokens !== null && Number.isSafeInteger(usage.outputTokens)) span.setAttribute("gen_ai.usage.output_tokens", usage.outputTokens);
      } catch { /* tracing is best effort */ }
    },
    /** Gateway/observability attributes (hashed, counted, costed — never content). Best-effort. */
    setGatewayAttributes(attrs: Record<string, string | number | boolean>) {
      if (!span) return;
      try { span.setAttributes(attrs); } catch { /* tracing is best effort */ }
    },
    error(category: "error" | "timeout" | "malformed" | "empty" | "cancelled") {
      try { span?.setAttribute("error.type", category); span?.setStatus({ code: SpanStatusCode.ERROR }); } catch { /* no raw exception */ }
    },
    end() { try { span?.end(); } catch { /* never mask provider behavior */ } },
  };
}
