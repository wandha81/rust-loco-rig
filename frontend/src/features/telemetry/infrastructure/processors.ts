import type { Context } from "@opentelemetry/api";
import type { Span, SpanProcessor, ReadableSpan } from "@opentelemetry/sdk-trace-base";
import { estimateCost, type PricingInput } from "@/features/delivery";
import { getRimoraContext } from "./context";
import { RIMORA_ATTR } from "./semconv";

/**
 * D3 dual-write, adapted: there is no OpenInference LangChain instrumentor in this repo
 * (the ADR's `@arizeai/openinference-instrumentation-langchain` is not a dependency, and
 * the existing `ai_call_spans` LangChain callback rows already occupy that seam). What
 * this processor guarantees is the ADR contract on the spans that DO flow through the
 * single provider: OpenInference-shaped attributes (`llm.*`) are copied into GenAI
 * semconv (`gen_ai.*`) at end, and server-side rimora.* context is stamped at start.
 * ReadableSpan attributes are mutated post-end before export — the SDK hands processors
 * a mutable bag at this point; the cast is the one documented seam.
 */
export class GenAiSpanProcessor implements SpanProcessor {
  onStart(span: Span, _parentContext: Context): void {
    try {
      const context = getRimoraContext();
      if (!context) return;
      span.setAttribute(RIMORA_ATTR.tenantId, context.tenantId);
      span.setAttribute(RIMORA_ATTR.workflowId, context.workflowId);
      if (context.phase) span.setAttribute(RIMORA_ATTR.phase, context.phase);
      if (context.node) span.setAttribute(RIMORA_ATTR.node, context.node);
      if (context.agentId !== undefined) span.setAttribute(RIMORA_ATTR.agentId, String(context.agentId));
      if (context.threadId) span.setAttribute(RIMORA_ATTR.threadId, context.threadId);
      if (context.delegationRunId) span.setAttribute(RIMORA_ATTR.delegationRunId, context.delegationRunId);
    } catch { /* telemetry must never alter execution */ }
  }

  onEnd(span: ReadableSpan): void {
    try {
      const attrs = span.attributes as Record<string, unknown>;
      if (attrs["openinference.span.kind"] === "LLM" || typeof attrs["llm.model_name"] === "string") {
        if (attrs["llm.model_name"] !== undefined && attrs["gen_ai.request.model"] === undefined) {
          attrs["gen_ai.request.model"] = attrs["llm.model_name"];
        }
        if (attrs["llm.system"] !== undefined && attrs["gen_ai.provider.name"] === undefined) {
          attrs["gen_ai.provider.name"] = attrs["llm.system"];
        }
        if (attrs["llm.token_count.prompt"] !== undefined && attrs["gen_ai.usage.input_tokens"] === undefined) {
          attrs["gen_ai.usage.input_tokens"] = attrs["llm.token_count.prompt"];
        }
        if (attrs["llm.token_count.completion"] !== undefined && attrs["gen_ai.usage.output_tokens"] === undefined) {
          attrs["gen_ai.usage.output_tokens"] = attrs["llm.token_count.completion"];
        }
        if (attrs["gen_ai.operation.name"] === undefined) attrs["gen_ai.operation.name"] = "chat";
      }
    } catch { /* best-effort dual-write */ }
  }

  shutdown(): Promise<void> { return Promise.resolve(); }
  forceFlush(): Promise<void> { return Promise.resolve(); }
}

/** Pricing lookup port. The DB-backed resolver lives in `provider.ts`; tests inject a fake. */
export type PricingResolver = (provider: string, modelId: string) => Promise<PricingInput | null>;

/**
 * D4 cost attribution on spans. Uses the repo's existing integer-minor estimator
 * (`features/delivery/domain/cost-estimate.ts`) so span cost and the Phase-3E ledger can never
 * disagree about arithmetic. Money rule (README): IDR amounts are whole rupiah in
 * `*_minor` columns — so `rimora.cost_minor` + `rimora.cost_currency` are always set
 * when computable, and `rimora.cost_usd` is set ONLY for USD-priced rows (never by
 * mislabelling rupiah as dollars). Missing usage/pricing yields no cost attribute:
 * an unknown cost is honest, a guessed one is not (ADR-0030 §3.4 deviation, recorded
 * in the CR). The ADR's "fail the call when usage is missing" is likewise NOT adopted:
 * it would break the repo's best-effort telemetry contract and the local fallback.
 */
export class TokenCostProcessor implements SpanProcessor {
  constructor(private readonly resolvePricing: PricingResolver) {}

  onStart(): void { /* cost is computed at end, when usage is known */ }

  onEnd(span: ReadableSpan): void {
    void this.price(span).catch(() => { /* telemetry must never alter execution */ });
  }

  private async price(span: ReadableSpan): Promise<void> {
    await applySpanCost(span.attributes as Record<string, unknown>, this.resolvePricing);
  }

  shutdown(): Promise<void> { return Promise.resolve(); }
  forceFlush(): Promise<void> { return Promise.resolve(); }
}

/** Shared cost computation for the processor (best-effort) and the exporter (authoritative). */
export async function applySpanCost(attrs: Record<string, unknown>, resolvePricing: PricingResolver): Promise<void> {
  if (attrs[RIMORA_ATTR.costMinor] !== undefined) return;
  const provider = typeof attrs["gen_ai.provider.name"] === "string" ? attrs["gen_ai.provider.name"] : null;
  const model = typeof attrs["gen_ai.request.model"] === "string" ? attrs["gen_ai.request.model"] : null;
  if (!provider || !model) return;
  const input = typeof attrs["gen_ai.usage.input_tokens"] === "number" ? attrs["gen_ai.usage.input_tokens"] : null;
  const output = typeof attrs["gen_ai.usage.output_tokens"] === "number" ? attrs["gen_ai.usage.output_tokens"] : null;
  if (input === null || output === null) return;
  const pricing = await resolvePricing(provider, model);
  const estimate = estimateCost({ usageSource: "provider", inputTokens: input, outputTokens: output, pricing });
  if (estimate.kind !== "known") return;
  attrs[RIMORA_ATTR.costMinor] = estimate.amountMinor;
  attrs[RIMORA_ATTR.costCurrency] = estimate.currency;
  if (estimate.currency === "USD") {
    attrs[RIMORA_ATTR.costUsd] = Math.round((estimate.amountMinor / 100) * 1_000_000) / 1_000_000;
  }
  const cacheRead = attrs["gen_ai.usage.cache_read.input_tokens"];
  attrs[RIMORA_ATTR.cacheHit] = typeof cacheRead === "number" && cacheRead > 0;
}

import type { SpanExporter } from "@opentelemetry/sdk-trace-base";
import type { ExportResult } from "@opentelemetry/core";
import type { ReadableSpan as ExportableSpan } from "@opentelemetry/sdk-trace-base";

/**
 * Authoritative cost path (ADR-0030 §3.2 pipeline order GenAi -> Cost -> Sqlite):
 * prices each span BEFORE the inner exporter persists it, so the stored row always
 * carries the cost attributes when computable. A processor-level `onEnd` cannot do
 * this reliably because the pricing lookup is async and export must not race it.
 */
export class TokenCostExporter implements SpanExporter {
  constructor(
    private readonly inner: SpanExporter,
    private readonly resolvePricing: PricingResolver,
  ) {}

  async export(spans: ExportableSpan[], resultCallback: (result: ExportResult) => void): Promise<void> {
    for (const span of spans) {
      try { await applySpanCost(span.attributes as Record<string, unknown>, this.resolvePricing); } catch { /* keep the span */ }
    }
    this.inner.export(spans, resultCallback);
  }

  shutdown(): Promise<void> { return this.inner.shutdown(); }
  forceFlush(): Promise<void> { return this.inner.forceFlush ? this.inner.forceFlush() : Promise.resolve(); }
}

