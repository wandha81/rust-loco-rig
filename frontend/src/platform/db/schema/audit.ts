import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { autoIncrementId, currentTimestampMs } from "./common";
import { agents } from "./agents";

/**
 * AI call telemetry: one append-only row per provider attempt made through `callProvider`.
 *
 * This is intentionally *not* part of the governance audit trail (which stores the record of
 * what the company did). It is harness observability — how the model layer behaved — kept in
 * its own table so `/audit` noise, retention marks and actor keys stay about decisions.
 *
 * Privacy: API keys, authorization values, cookies and key-slot names are never written here.
 * Header values pass through `redactHeaders` first. Request/response bodies are captured only
 * when the operator opts in (`assistant_settings.ai_call_observability`), are capped by
 * `maxBodyChars`, and set `body_truncated` when cut.
 *
 * Retention never deletes: `archived_at` hides a row from the default list.
 */
export const aiCalls = sqliteTable(
  "ai_calls",
  {
    id: autoIncrementId(),
    /** Correlation id handed back to the caller and used in `/ai-calls?call=` links. */
    callId: text("call_id").notNull(),
    createdAt: currentTimestampMs("created_at"),
    provider: text("provider").notNull(), // openai | anthropic | google | opencode | opencode_payg
    modelId: text("model_id").notNull(), // provider-facing model string, not the catalogue row
    /** chat | scrum | meeting | sdlc_report */
    workflow: text("workflow").notNull().default("chat"),
    // Phase 3E: nullable correlation ids (delegation / task / run). Observational only —
    // no FK, written only when a caller supplies them, and they never feed back into the
    // provider-reported usage columns below.
    delegationRunId: text("delegation_run_id"),
    agentTaskId: text("agent_task_id"),
    runId: text("run_id"),
    /** Nulled when a bot is removed; `actorName` is the snapshot that survives. */
    actorId: integer("actor_id").references(() => agents.id, { onDelete: "set null" }),
    actorName: text("actor_name").notNull().default(""),
    /** success | error | timeout | malformed | empty */
    status: text("status").notNull().default("error"),
    /** http_4xx | http_5xx | timeout | network | malformed | empty_reply | no_key — never raw provider text. */
    errorCategory: text("error_category"),
    latencyMs: integer("latency_ms").notNull().default(0),
    providerRequestId: text("provider_request_id"),
    /** The exact provider endpoint hit, captured at call time: scheme://host[:port]. */
    endpointBaseUrl: text("endpoint_base_url"),
    /** Path (+query) appended to the base, e.g. `/v1/chat/completions`. */
    endpointPath: text("endpoint_path"),
    /** HTTP method as sent (`POST` today); null for rows recorded before this existed. */
    endpointMethod: text("endpoint_method"),
    // Provider-reported counts only. Estimates never land in these columns.
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    cacheReadTokens: integer("cache_read_tokens"),
    cacheCreationTokens: integer("cache_creation_tokens"),
    totalTokens: integer("total_tokens"),
    /** provider | missing */
    usageSource: text("usage_source").notNull().default("missing"),
    /** The provider's own usage object, preserved verbatim for later inspection. */
    usageRawJson: text("usage_raw_json", { mode: "json" }).$type<Record<string, unknown> | null>(),
    requestBytes: integer("request_bytes").notNull().default(0),
    responseBytes: integer("response_bytes").notNull().default(0),
    /** SHA-256 hex of the serialized request body, so identical prompts can be matched. */
    requestHash: text("request_hash").notNull().default(""),
    responseHash: text("response_hash").notNull().default(""),
    requestHeadersJson: text("request_headers_json", { mode: "json" }).$type<Record<string, string> | null>(),
    responseHeadersJson: text("response_headers_json", { mode: "json" }).$type<Record<string, string> | null>(),
    requestBody: text("request_body"),
    responseBody: text("response_body"),
    /** inline = legacy TEXT body · file = relative path under AI_CALL_BLOB_ROOT · none = not stored */
    bodyStorage: text("body_storage").notNull().default("inline"),
    bodyCaptured: integer("body_captured", { mode: "boolean" }).notNull().default(false),
    bodyTruncated: integer("body_truncated", { mode: "boolean" }).notNull().default(false),
    /** Character counts per prompt layer; estimates for diagnostics, not token counts. */
    promptComponentsJson: text("prompt_components_json", { mode: "json" })
      .$type<{ systemChars?: number; contextChars?: number; skillsChars?: number; historyChars?: number; userTurnChars?: number; totalChars?: number } | null>(),
    archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
  },
  (t) => [
    uniqueIndex("ai_calls_call_id_idx").on(t.callId),
    index("ai_calls_created_idx").on(t.createdAt),
    index("ai_calls_provider_idx").on(t.provider),
    index("ai_calls_workflow_idx").on(t.workflow),
    index("ai_calls_actor_idx").on(t.actorId),
    index("ai_calls_status_idx").on(t.status),
  ],
);

/**
 * Retention runs. The audit log is append-only, so retention never deletes: it records a
 * run here and marks the rows it hides. `kind` separates an archival run from a change to
 * the retention window itself, so both appear in the log's own trail.
 */
export const auditRuns = sqliteTable(
  "audit_runs",
  {
    id: autoIncrementId(),
    /** archive | window */
    kind: text("kind").notNull().default("archive"),
    /** The window in force when the run happened; 0 means the window was set to "never". */
    windowDays: integer("window_days").notNull().default(0),
    /** The cutoff the run applied: rows older than this were hidden. */
    cutoffAt: integer("cutoff_at", { mode: "timestamp_ms" }).notNull(),
    rowCount: integer("row_count").notNull().default(0),
    actorId: integer("actor_id").references(() => agents.id, { onDelete: "set null" }),
    actorName: text("actor_name").notNull().default(""),
    createdAt: currentTimestampMs("created_at"),
  },
  (t) => [index("audit_runs_created_idx").on(t.createdAt)],
);

/**
 * The rows a run hid. One row per (trail, source id) — never a copy of the record and never
 * a delete, so the trail underneath stays intact and can still be shown through the filter.
 */
export const auditArchiveMarks = sqliteTable(
  "audit_archive_marks",
  {
    id: autoIncrementId(),
    runId: integer("run_id")
      .notNull()
      .references(() => auditRuns.id, { onDelete: "cascade" }),
    /** project_activity | status_request | standup | meeting | context | finance */
    source: text("source").notNull(),
    sourceId: integer("source_id").notNull(),
    archivedAt: currentTimestampMs("archived_at"),
  },
  (t) => [
    uniqueIndex("audit_archive_marks_unique_idx").on(t.source, t.sourceId),
    index("audit_archive_marks_run_idx").on(t.runId),
  ],
);
