import { aiTraceSpansEnabled } from "@/platform/config/trace-spans";
import type { RecordTraceSpan } from "./record-trace-span";
import { createAiTraceSpanSession, type AiTraceSpanCorrelation } from "./ai-call-callback";
import { runWithAiTraceSpanStore } from "@/platform/ai/span-context";

/**
 * Composition point for Design B trace spans: one request-local session per agent
 * invocation, entered through AsyncLocalStorage so nested provider attempts can join
 * the real post-insert `ai_calls.call_id` (see `span-context.ts`).
 *
 * Gate semantics (CR §5 S3, owner decision): with `AI_TRACE_SPANS_ENABLED` unset or
 * anything but the exact literal `"true"`, this runs `fn` untouched — no session, no
 * repository construction, no ALS store, no correlation-link work. With the flag on,
 * callback failures still never reach `fn`: the session swallows them and `dispose`
 * keeps an in-flight link window alive without delaying the reply.
 */
export async function runWithAiTraceSpans<T>(
  options: {
    /** The insert-only span writer; never invoked when the flag is off. */
    recordTraceSpan: RecordTraceSpan;
    correlation: AiTraceSpanCorrelation;
    graceMs?: number;
  },
  fn: () => Promise<T>,
): Promise<T> {
  if (!aiTraceSpansEnabled()) return fn();
  const session = createAiTraceSpanSession({
    recordTraceSpan: options.recordTraceSpan,
    correlation: options.correlation,
    ...(options.graceMs !== undefined ? { graceMs: options.graceMs } : {}),
  });
  try {
    return await runWithAiTraceSpanStore({ session }, fn);
  } finally {
    session.dispose();
  }
}
