import { createHash } from "node:crypto";
import { TraceFlags, trace, type Tracer } from "@opentelemetry/api";
import type { InferenceTracing } from "@/features/telemetry";
import { getAiTraceSpanStore } from "@/platform/ai/span-context";

/**
 * Design B correlation channel (S0 locked decision): a local minimal tracer whose
 * spans carry valid, non-exported OTel contexts derived from the current attempt's
 * LangChain run id, plus the `onAuditCorrelation` hook that joins the real post-insert
 * `ai_calls.call_id` to the pending LLM span. `ai-trace.ts` itself is untouched.
 *
 * Composed over the caller's tracing when one is present (the caller's tracer and
 * parent context survive; the correlation hook is added). With no request-local store
 * — flag off, or a site outside a span session — the caller's tracing is returned
 * unchanged, so disabled behavior is byte-identical.
 */

function derivedHex(seed: string, chars: number): string {
  return createHash("sha256").update(seed).digest("hex").slice(0, chars);
}

/**
 * Stateless tracer: every `startSpan` re-reads the request-local store, so contexts
 * always reflect the attempt currently executing. `startActiveSpan` is never used by
 * the audit path but is provided so the object satisfies the Tracer contract.
 */
function localTracer(): Tracer {
  const tracer = {
    startSpan(name: string) {
      const store = getAiTraceSpanStore();
      const seed = store?.attemptRunId ?? `${name}:${Math.random()}`;
      return trace.wrapSpanContext({
        traceId: derivedHex(`rimora-trace:${seed}`, 32),
        spanId: derivedHex(`rimora-span:${seed}`, 16),
        traceFlags: TraceFlags.SAMPLED,
        isRemote: false,
      });
    },
    startActiveSpan<F>(name: string, ...rest: unknown[]): F {
      const fn = [...rest].reverse().find((arg) => typeof arg === "function") as F | undefined;
      const store = getAiTraceSpanStore();
      const span = this.startSpan(name);
      return fn ? (fn as (value: unknown) => F)(span) : (undefined as unknown as F);
    },
  };
  return tracer as unknown as Tracer;
}

/**
 * Returns the `InferenceTracing` a model constructor should receive. Inside an active
 * span session this always yields a value whose `onAuditCorrelation` joins the real
 * call id; outside one (flag off) the caller's tracing passes through untouched.
 */
export function composeAiTraceSpanInference(caller: InferenceTracing | undefined): InferenceTracing | undefined {
  const store = getAiTraceSpanStore();
  if (!store) return caller;
  return {
    tracer: caller?.tracer ?? localTracer(),
    ...(caller?.parent !== undefined ? { parent: caller.parent } : {}),
    onAuditCorrelation: (value) => {
      try {
        caller?.onAuditCorrelation?.(value);
      } catch {
        /* caller hooks must not break the join */
      }
      const current = getAiTraceSpanStore();
      // attemptRunId is the LangChain run id of the provider attempt that is writing
      // its ai_calls row — the same id the pending llm span was opened with.
      current?.session.noteCallInsert(current.attemptRunId, value.callId);
    },
  };
}
