/**
 * Narrow persistence port for Design B trace spans (`ai_call_spans`).
 *
 * The AI layer depends on this interface only — never on a repository. The concrete
 * insert-only writer lives at `src/platform/db/repositories/ai-call-spans.ts` and is
 * injected at the server-side composition points (structurally typed; the platform layer
 * must not import this module upward). Implementations must be insert-only and are called
 * only after the span row has been sanitized and bounded by the callback writer.
 */

export type TraceSpanKind = "chain" | "llm" | "tool";
export type TraceSpanStatus = "ok" | "error" | "cancelled";
/** Allow-listed, pre-bounded diagnostic values. Never content, arguments or raw errors. */
export type TraceSpanAttrs = Record<string, string | number | boolean>;

export interface TraceSpanRecord {
  /** LangChain run id of the observed run; unique primary key. */
  spanId: string;
  /** Root run id of the invocation. */
  traceId: string;
  parentSpanId: string | null;
  kind: TraceSpanKind;
  /** ≤ 120 characters, sanitized; never a message, prompt or argument value. */
  name: string;
  /** Epoch ms. */
  startedAt: number;
  durationMs: number;
  status: TraceSpanStatus;
  attrs: TraceSpanAttrs | null;
  /** Real `ai_calls.call_id` after its insert, else null. Never synthesized. */
  callId: string | null;
  workflow: string | null;
  runId: string | null;
  agentTaskId: string | null;
  delegationRunId: string | null;
}

/** Insert-only writer. Rejecting is allowed here; the callback handler must catch it. */
export type RecordTraceSpan = (span: TraceSpanRecord) => Promise<void>;
