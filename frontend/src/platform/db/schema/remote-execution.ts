import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { autoIncrementId, currentTimestampMs } from "./common";
import { agents } from "./agents";
import { projects } from "./projects";

/**
 * Remote approval requests: an operator created one through a messaging or email
 * channel, and it awaits approve/reject from an authorized actor. Tokens are
 * single-use and short-lived; the row is the source of truth.
 */
export const approvalRequests = sqliteTable("approval_requests", {
  id: autoIncrementId(),
  /** Non-secret storage locator. New rows never store the signed bearer itself. */
  token: text("token").notNull().unique(),
  /** SHA-256 of the signed bearer; nullable only for pre-remediation legacy rows. */
  tokenHash: text("token_hash").unique(),
  /** SHA-256 of the opaque provider callback reference; never the reference itself. */
  callbackRefHash: text("callback_ref_hash").unique(),
  action: text("action").notNull(), // e.g. "phase_status_change", "verification_pull"
  description: text("description").notNull(), // human-readable summary
  payloadJson: text("payload_json", { mode: "json" }).notNull().default({}), // action input
  projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
  actorId: integer("actor_id").references(() => agents.id, { onDelete: "set null" }), // who created it
  actorName: text("actor_name").notNull().default(""), // snapped at write
  status: text("status").notNull().default("pending"), // pending | approved | rejected | expired
  resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
  resolvedById: integer("resolved_by_id").references(() => agents.id, { onDelete: "set null" }),
  resolvedByName: text("resolved_by_name").notNull().default(""),
  channel: text("channel").notNull(), // telegram | discord | whatsapp | email
  channelRef: text("channel_ref").notNull(), // chat id / email / etc.
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: currentTimestampMs("created_at"),
}, (t) => [
  index("approval_requests_status_idx").on(t.status),
  index("approval_requests_token_idx").on(t.token),
  index("approval_requests_expires_idx").on(t.expiresAt),
]);

/**
 * Remote execution jobs: a bounded server action triggered from a messaging or
 * email channel via a signed command token. The row is a state machine; every
 * claim and terminal transition is also appended to `remote_execution_events`.
 */
export const remoteExecutionJobs = sqliteTable("remote_execution_jobs", {
  id: autoIncrementId(),
  /** Non-secret storage locator. New rows never store the signed command bearer itself. */
  token: text("token").notNull().unique(),
  tokenHash: text("token_hash").unique(),
  callbackRefHash: text("callback_ref_hash").unique(),
  action: text("action").notNull(), // e.g. "pull_verification_evidence", "set_project_phase_status"
  payloadJson: text("payload_json", { mode: "json" }).notNull().default({}),
  projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
  actorId: integer("actor_id").references(() => agents.id, { onDelete: "set null" }),
  actorName: text("actor_name").notNull().default(""), // snapped at write
  status: text("status").notNull().default("queued"), // queued | running | completed | failed | rejected
  /** Atomic claim/lease metadata. A second caller can never dispatch a claimed job. */
  claimId: text("claim_id"),
  claimedAt: integer("claimed_at", { mode: "timestamp_ms" }),
  leaseExpiresAt: integer("lease_expires_at", { mode: "timestamp_ms" }),
  startedAt: integer("started_at", { mode: "timestamp_ms" }),
  attempts: integer("attempts").notNull().default(0),
  resultJson: text("result_json", { mode: "json" }),
  error: text("error"),
  channel: text("channel").notNull(),
  channelRef: text("channel_ref").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
  createdAt: currentTimestampMs("created_at"),
}, (t) => [
  index("remote_execution_jobs_status_idx").on(t.status),
  index("remote_execution_jobs_token_idx").on(t.token),
  index("remote_execution_jobs_expires_idx").on(t.expiresAt),
  index("remote_execution_jobs_lease_idx").on(t.status, t.leaseExpiresAt),
]);

/**
 * Durable provider callback/replay evidence for the legacy compatibility boundary.
 * The unique `(channel, event_id)` key makes provider retries idempotent. Actor references and
 * callback values are stored only as SHA-256 digests; raw provider bodies are never persisted.
 */
export const remoteProviderEvents = sqliteTable("remote_provider_events", {
  id: autoIncrementId(),
  channel: text("channel").notNull(),
  eventId: text("event_id").notNull(),
  approvalRequestId: integer("approval_request_id").references(() => approvalRequests.id, { onDelete: "set null" }),
  remoteExecutionJobId: integer("remote_execution_job_id").references(() => remoteExecutionJobs.id, { onDelete: "set null" }),
  actorRefHash: text("actor_ref_hash").notNull(),
  outcome: text("outcome").notNull().default("received"), // received | applied | refused | duplicate
  reason: text("reason"),
  createdAt: currentTimestampMs("created_at"),
}, (t) => [
  uniqueIndex("remote_provider_events_channel_event_idx").on(t.channel, t.eventId),
  index("remote_provider_events_approval_idx").on(t.approvalRequestId),
  index("remote_provider_events_job_idx").on(t.remoteExecutionJobId),
  index("remote_provider_events_created_idx").on(t.createdAt),
]);

/** Append-only remote-job claim and terminal evidence; contains no payload or provider body. */
export const remoteExecutionEvents = sqliteTable("remote_execution_events", {
  id: autoIncrementId(),
  remoteExecutionJobId: integer("remote_execution_job_id")
    .notNull()
    .references(() => remoteExecutionJobs.id, { onDelete: "cascade" }),
  eventType: text("event_type").notNull(), // claimed | completed | failed | rejected | lease_expired
  claimId: text("claim_id"),
  actorId: integer("actor_id").references(() => agents.id, { onDelete: "set null" }),
  actorName: text("actor_name").notNull().default(""),
  reason: text("reason"),
  createdAt: currentTimestampMs("created_at"),
}, (t) => [
  index("remote_execution_events_job_idx").on(t.remoteExecutionJobId, t.createdAt),
  index("remote_execution_events_claim_idx").on(t.claimId),
]);
