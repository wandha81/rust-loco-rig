import {
  index,
  integer,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import { currentTimestampMs } from "./common";

/**
 * First-class agent trace spans (Design B): one append-only row per observed LangChain
 * callback run, beside — never inside — the `ai_calls` provider-attempt audit.
 *
 * Invariants (see docs/change-requests/20261216T120544Z-cr-agent-trace-spans.md):
 * - Append-only: no UPDATE/DELETE writer exists for this table; retention is excluded.
 * - Privacy: rows carry no prompts, messages, completions, tool arguments/results, headers,
 *   secrets, raw errors or token counts. `attrs_json` holds allow-listed diagnostics only,
 *   bounded in key count and serialized size by the writer.
 * - `call_id` is observational: the real `ai_calls.call_id` of the provider attempt the run
 *   produced, joined only after that audit row's insert — otherwise null. Deliberately no
 *   foreign key, so `ai_calls` archival can never touch span rows and span rows can never
 *   cascade into the audit trail.
 * - Identifiers are observational only, never identity, authorization or approval evidence.
 */
export const aiCallSpans = sqliteTable(
  "ai_call_spans",
  {
    /** The LangChain run id of the observed run; exactly one lifecycle row per run. */
    spanId: text("span_id").primaryKey(),
    /** Root run id of the invocation the span belongs to; groups the waterfall. */
    traceId: text("trace_id").notNull(),
    /** Callback parent run id when present; null for the root run. */
    parentSpanId: text("parent_span_id"),
    /** chain | llm | tool */
    kind: text("kind").notNull(),
    /** Bounded run/tool name (≤ 120 chars enforced by the writer); never message content. */
    name: text("name").notNull(),
    /** Epoch milliseconds when the observed run started. */
    startedAt: integer("started_at").notNull(),
    durationMs: integer("duration_ms").notNull().default(0),
    /** ok | error | cancelled */
    status: text("status").notNull().default("ok"),
    /** Allow-listed diagnostic attributes only; bounded by the writer; null when empty. */
    attrsJson: text("attrs_json", { mode: "json" })
      .$type<Record<string, string | number | boolean> | null>(),
    /** Real `ai_calls.call_id` post-insert, or null when no row exists / link unverified. */
    callId: text("call_id"),
    /** Server-supplied correlation, mirroring the ai_calls columns; observational only. */
    workflow: text("workflow"),
    runId: text("run_id"),
    agentTaskId: text("agent_task_id"),
    delegationRunId: text("delegation_run_id"),
    createdAt: currentTimestampMs("created_at"),
  },
  (t) => [
    index("ai_call_spans_trace_started_idx").on(t.traceId, t.startedAt),
    index("ai_call_spans_created_idx").on(t.createdAt),
    index("ai_call_spans_call_idx").on(t.callId),
  ],
);
