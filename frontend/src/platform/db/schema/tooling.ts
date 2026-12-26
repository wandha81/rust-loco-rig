import {
  index,
  integer,
  sqliteTable,
  primaryKey,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import type { ToolErrorCategory, ToolRequestStatus, ToolSource } from "@/shared/db-schema-types";
import { autoIncrementId, currentTimestampMs } from "./common";
import { agents } from "./agents";
import { approvalRequests, remoteExecutionJobs } from "./remote-execution";

/** A provider/channel-neutral, bounded tool request. Payloads are validated JSON and never copied into events. */
export const toolExecutionRequests = sqliteTable("tool_execution_requests", {
  id: autoIncrementId(),
  requestId: text("request_id").notNull().unique(),
  toolName: text("tool_name").notNull(),
  toolVersion: integer("tool_version").notNull(),
  argumentsJson: text("arguments_json", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
  argumentsHash: text("arguments_hash").notNull(),
  principalAgentId: integer("principal_agent_id").references(() => agents.id, { onDelete: "set null" }),
  principalNameSnapshot: text("principal_name_snapshot").notNull().default("System"),
  principalSource: text("principal_source").$type<ToolSource>().notNull(),
  source: text("source").$type<ToolSource>().notNull(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  status: text("status").$type<ToolRequestStatus>().notNull().default("received"),
  policyVersion: integer("policy_version").notNull().default(1),
  resultJson: text("result_json", { mode: "json" }).$type<unknown | null>(),
  errorCategory: text("error_category").$type<ToolErrorCategory | null>(),
  errorDetail: text("error_detail"),
  /**
   * M2 approval challenge. Only the SHA-256 of each issued bearer is stored; the bearer itself
   * exists in the outbound email and nowhere else. `approval_expires_at` is the fixed 24-hour
   * window, and a null hash means no challenge was ever issued for this request.
   */
  approvalTokenHash: text("approval_token_hash"),
  approvalRejectTokenHash: text("approval_reject_token_hash"),
  approvalExpiresAt: integer("approval_expires_at", { mode: "timestamp_ms" }),
  approvalChannel: text("approval_channel").$type<ToolSource | null>(),
  /**
   * M3 Telegram challenge. Only the SHA-256 of the opaque callback reference is stored; the
   * reference itself exists in the Telegram message that carries the buttons and nowhere else.
   * A null hash means no Telegram notice was ever issued for this request.
   */
  telegramCallbackRefHash: text("telegram_callback_ref_hash"),
  createdAt: currentTimestampMs("created_at"),
  updatedAt: currentTimestampMs("updated_at"),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
}, (t) => [
  index("tool_req_status_idx").on(t.status),
  index("tool_req_tool_idx").on(t.toolName, t.toolVersion),
  index("tool_req_principal_idx").on(t.principalAgentId),
  uniqueIndex("tool_req_telegram_ref_idx").on(t.telegramCallbackRefHash),
]);

/**
 * Durable Telegram webhook update dedupe (M3). `update_id` is Telegram's update identifier; the
 * primary key makes a concurrent replay lose the insert race, and `callback_query_id` is unique
 * so the same button press cannot be counted twice even if Telegram re-delivers it under a new
 * update id. Rows are pruned after the Telegram retry window (see `features/approvals/infrastructure/ingress/telegram.ts`).
 */
export const toolTelegramUpdates = sqliteTable("tool_telegram_updates", {
  updateId: text("update_id").notNull().primaryKey(),
  userId: integer("user_id").notNull(),
  chatId: integer("chat_id"),
  callbackQueryId: text("callback_query_id").notNull(),
  /** `received` while the decision is being applied, then `applied` or `refused`. */
  outcome: text("outcome").notNull().default("received"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (t) => [
  uniqueIndex("tool_telegram_updates_callback_idx").on(t.callbackQueryId),
  index("tool_telegram_updates_created_idx").on(t.createdAt),
]);

/** A single-use decision. Only the SHA-256 token hash is retained. */
export const toolApprovals = sqliteTable("tool_approvals", {
  id: autoIncrementId(),
  requestId: text("request_id").notNull().references(() => toolExecutionRequests.requestId, { onDelete: "restrict" }),
  tokenHash: text("token_hash").notNull().unique(),
  decision: text("decision").$type<"approved" | "rejected" | "expired">().notNull(),
  authenticatedApproverId: integer("authenticated_approver_id").references(() => agents.id, { onDelete: "set null" }),
  approverNameSnapshot: text("approver_name_snapshot").notNull().default(""),
  channelEvidence: text("channel_evidence", { mode: "json" }).$type<{ source: ToolSource; channelRef?: string } | null>(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  decidedAt: integer("decided_at", { mode: "timestamp_ms" }),
  argumentsHashAtDecision: text("arguments_hash_at_decision").notNull(),
}, (t) => [uniqueIndex("tool_approval_request_unique_idx").on(t.requestId)]);

/**
 * Append-only capture of the inbound request that carried an approve/reject decision, for the
 * controlled tool harness and the legacy remote-approval boundary.
 *
 * Headers and bodies are redacted and bounded before they reach this table: approval bearers,
 * CSRF tokens, Telegram callback references and numeric user/chat ids are never stored raw.
 * A row is diagnostic evidence only; the decision itself lives in `tool_approvals`,
 * `approval_requests` or `remote_provider_events`.
 */
export const approvalChannelEvents = sqliteTable("approval_channel_events", {
  id: autoIncrementId(),
  channel: text("channel").$type<"telegram" | "email">().notNull(),
  surface: text("surface").$type<"tool_harness" | "legacy_remote">().notNull(),
  /** The harness request this decision belongs to, when the callback resolved one. */
  toolRequestId: text("tool_request_id").references(() => toolExecutionRequests.requestId, { onDelete: "set null" }),
  approvalRequestId: integer("approval_request_id").references(() => approvalRequests.id, { onDelete: "set null" }),
  remoteExecutionJobId: integer("remote_execution_job_id").references(() => remoteExecutionJobs.id, { onDelete: "set null" }),
  decision: text("decision"), // approved | rejected | execute
  outcome: text("outcome"), // applied | refused | duplicate | error
  httpStatus: integer("http_status"),
  method: text("method").notNull(),
  path: text("path").notNull(),
  requestHeadersJson: text("request_headers_json", { mode: "json" }).$type<Record<string, string> | null>(),
  /** Redacted, bounded text. The raw body exists only transiently in memory. */
  requestBody: text("request_body"),
  /** The application reply for this exchange (ack text or JSON), also redacted and bounded. */
  responseStatus: integer("response_status"),
  responseHeadersJson: text("response_headers_json", { mode: "json" }).$type<Record<string, string> | null>(),
  responseBody: text("response_body"),
  /** SHA-256 of the raw body, so a stored body can be checked against what arrived. */
  bodyHash: text("body_hash").notNull().default(""),
  bodyTruncated: integer("body_truncated", { mode: "boolean" }).notNull().default(false),
  createdAt: currentTimestampMs("created_at"),
}, (t) => [
  index("approval_channel_tool_idx").on(t.toolRequestId, t.createdAt),
  index("approval_channel_created_idx").on(t.createdAt),
]);

/** Append-only state transition evidence. It contains hashes and bounded summaries, never arguments or bearer values. */
export const toolExecutionEvents = sqliteTable("tool_execution_events", {
  id: autoIncrementId(),
  requestId: text("request_id").notNull().references(() => toolExecutionRequests.requestId, { onDelete: "restrict" }),
  fromStatus: text("from_status").$type<ToolRequestStatus | null>(),
  toStatus: text("to_status").$type<ToolRequestStatus>().notNull(),
  actorId: integer("actor_id").references(() => agents.id, { onDelete: "set null" }),
  actorNameSnapshot: text("actor_name_snapshot").notNull().default(""),
  summary: text("summary").notNull().default(""),
  argumentsHash: text("arguments_hash").notNull().default(""),
  createdAt: currentTimestampMs("created_at"),
}, (t) => [index("tool_events_request_idx").on(t.requestId, t.createdAt)]);
