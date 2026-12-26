import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { currentTimestampMs } from "./common";
import { agents } from "./agents";

/**
 * OTel-native observability plane (ADR-0030 D5/D7): one append-only row per span,
 * stored in OTLP-shaped form. `attrs_json` is the sanitized attribute bag — the D8
 * allow-list in `src/features/telemetry/infrastructure/semconv.ts` is the only writer path, so prompt/response
 * content can never be persisted here. Append-only is enforced by BEFORE UPDATE/DELETE
 * triggers in the migration SQL plus the absence of any UPDATE/DELETE writer. Span
 * rows are observational only: never identity, authorization, or approval evidence
 * (the append-only audit ledger remains authoritative, as with `ai_call_spans`).
 * Nanosecond timestamps are TEXT: epoch-nanosecond values exceed JS safe integers.
 */
export const otelSpans = sqliteTable(
  "otel_spans",
  {
    traceId: text("trace_id").notNull(),
    spanId: text("span_id").notNull(),
    parentSpanId: text("parent_span_id"),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("internal"),
    startNs: text("start_ns").notNull(),
    endNs: text("end_ns").notNull(),
    startedAtMs: integer("started_at_ms").notNull(),
    statusCode: text("status_code").notNull().default("unset"),
    /** Sanitized attributes only (D8 allow-list); bounded by the writer. */
    attrsJson: text("attrs_json").notNull().default("{}"),
    resourceJson: text("resource_json").notNull().default("{}"),
    scopeName: text("scope_name"),
    createdAt: currentTimestampMs("created_at"),
  },
  (t) => [
    primaryKey({ columns: [t.traceId, t.spanId] }),
    index("otel_spans_trace_started_idx").on(t.traceId, t.startedAtMs),
    index("otel_spans_started_idx").on(t.startedAtMs),
    index("otel_spans_name_idx").on(t.name),
  ],
);

/**
 * W1 ApprovalLedger (ADR-0030 §3.6): one append-only row per HITL gate decision,
 * hash-chained (`entry_hash` covers the payload + `prev_hash`) and HMAC-signed when
 * `APPROVAL_TOKEN_SECRET` is configured. This is the durable artifact the mermaid
 * wires every `interrupt()` gate into; the LangGraph checkpoint alone proves a pause,
 * not who decided what.
 */
export const approvalLedger = sqliteTable(
  "approval_ledger",
  {
    id: text("id").primaryKey(),
    gateId: text("gate_id").notNull(),
    threadId: text("thread_id").notNull(),
    checkpointId: text("checkpoint_id"),
    approverId: integer("approver_id").references(() => agents.id, { onDelete: "set null" }),
    approverRole: text("approver_role").notNull().default(""),
    decision: text("decision").$type<"APPROVE" | "REVISE" | "HOLD" | "REJECT" | "CANCEL">().notNull(),
    /** Bounded JSON: gate seal hashes / artifact hashes only, never content. */
    artifactHashesJson: text("artifact_hashes_json").notNull().default("{}"),
    justification: text("justification"),
    signature: text("signature").notNull(),
    prevHash: text("prev_hash").notNull(),
    entryHash: text("entry_hash").notNull(),
    createdAt: currentTimestampMs("created_at"),
  },
  (t) => [
    uniqueIndex("approval_ledger_entry_hash_idx").on(t.entryHash),
    index("approval_ledger_thread_idx").on(t.threadId, t.createdAt),
    index("approval_ledger_gate_idx").on(t.gateId, t.createdAt),
  ],
);
