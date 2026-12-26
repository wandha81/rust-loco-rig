import {
  index,
  integer,
  sqliteTable,
  primaryKey,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { autoIncrementId, currentTimestampMs } from "./common";
import { agents } from "./agents";
import { authUsers } from "./identity";
import { projects } from "./projects";

// ── Phase 1A: Durable DeepAgent Core (additive runtime tables) ────────────────

/**
 * Server-owned mapping from an opaque report run id to one LangGraph thread and its
 * authenticated owner/project/CTO. Existing checkpoint rows are intentionally not backfilled;
 * report-runtime access requires a live binding created by an authenticated server action.
 */
export const deepagentRunBindings = sqliteTable(
  "deepagent_run_bindings",
  {
    runId: text("run_id").primaryKey(),
    threadId: text("thread_id").notNull(),
    projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    principalUserId: integer("principal_user_id").notNull().references(() => authUsers.id, { onDelete: "cascade" }),
    principalAgentId: integer("principal_agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
    ctoAgentId: integer("cto_agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
    /** Child-specific binding fields are null on legacy/parent bindings. */
    agentId: integer("agent_id").references(() => agents.id, { onDelete: "cascade" }),
    parentRunId: text("parent_run_id"),
    asyncTaskId: text("async_task_id"),
    createdAt: currentTimestampMs("created_at"),
  },
  (t) => [
    uniqueIndex("deepagent_run_bindings_thread_unique_idx").on(t.threadId),
    index("deepagent_run_bindings_owner_project_idx").on(t.principalUserId, t.projectId, t.createdAt),
  ],
);

export const deepagentCheckpoints = sqliteTable(
  "deepagent_checkpoints",
  {
    threadId: text("thread_id").notNull(),
    checkpointNs: text("checkpoint_ns").notNull().default(""),
    checkpointId: text("checkpoint_id").notNull(),
    parentCheckpointId: text("parent_checkpoint_id"),
    type: text("type").notNull(),
    checkpointJson: text("checkpoint_json").notNull(),
    metadataJson: text("metadata_json").notNull(),
    createdAt: currentTimestampMs("created_at"),
  },
  (t) => [
    primaryKey({ columns: [t.threadId, t.checkpointNs, t.checkpointId] }),
    index("deepagent_checkpoints_thread_ns_idx").on(t.threadId, t.checkpointNs, t.createdAt),
  ],
);

export const deepagentCheckpointWrites = sqliteTable(
  "deepagent_checkpoint_writes",
  {
    threadId: text("thread_id").notNull(),
    checkpointNs: text("checkpoint_ns").notNull().default(""),
    checkpointId: text("checkpoint_id").notNull(),
    taskId: text("task_id").notNull(),
    idx: integer("idx").notNull(),
    channel: text("channel").notNull(),
    type: text("type").notNull(),
    valueJson: text("value_json").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.threadId, t.checkpointNs, t.checkpointId, t.taskId, t.idx] }),
  ],
);

export const deepagentContinuations = sqliteTable(
  "deepagent_continuations",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id").notNull(),
    runId: text("run_id").notNull(),
    sessionId: text("session_id").notNull(),
    agentId: integer("agent_id").notNull(),
    toolRequestId: text("tool_request_id").notNull(),
    principalId: text("principal_id").notNull(),
    toolName: text("tool_name").notNull(),
    argumentHash: text("argument_hash").notNull(),
    status: text("status").notNull().default("queued"), // awaiting_approval | queued | running | completed | dead_letter
    idempotencyKey: text("idempotency_key"),
    workerId: text("worker_id"),
    leaseToken: text("lease_token"),
    claimExpiresAt: integer("claim_expires_at"),
    retryCount: integer("retry_count").notNull().default(0),
    maxRetries: integer("max_retries").notNull().default(3),
    errorDetail: text("error_detail"),
    claimedAt: integer("claimed_at", { mode: "timestamp_ms" }),
    deliveredAt: integer("delivered_at"),
    dispatchedAt: integer("dispatched_at"),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
    createdAt: currentTimestampMs("created_at"),
  },
  (t) => [
    index("deepagent_continuations_status_idx").on(t.status, t.createdAt),
    index("deepagent_continuations_req_idx").on(t.toolRequestId),
    uniqueIndex("deepagent_continuations_idempotency_idx").on(t.idempotencyKey),
    index("deepagent_continuations_lease_idx").on(t.status, t.claimExpiresAt),
  ],
);

export const deepagentOffloads = sqliteTable(
  "deepagent_offloads",
  {
    sha256: text("sha256").primaryKey(),
    sessionId: text("session_id").notNull(),
    principalId: text("principal_id").notNull(),
    contentType: text("content_type").notNull().default("text/plain"),
    byteLength: integer("byte_length").notNull(),
    content: text("content").notNull(),
    createdAt: currentTimestampMs("created_at"),
  },
  (t) => [
    index("deepagent_offloads_session_idx").on(t.sessionId, t.createdAt),
  ],
);

export const agentScratchFiles = sqliteTable(
  "agent_scratch_files",
  {
    id: autoIncrementId(),
    threadId: text("thread_id").notNull(),
    principalId: integer("principal_id").notNull().references(() => agents.id),
    path: text("path").notNull(),
    content: text("content").notNull(),
    contentSha256: text("content_sha256").notNull(),
    byteLength: integer("byte_length").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
  },
  (t) => [
    uniqueIndex("agent_scratch_files_scope_path_idx").on(t.threadId, t.principalId, t.path),
    index("agent_scratch_files_expires_at_idx").on(t.expiresAt),
  ],
);

/** Append-only scoped memory. Deletion is represented by a new tombstone version. */
export const agentLongTermMemories = sqliteTable(
  "agent_long_term_memories",
  {
    id: autoIncrementId(),
    scopeType: text("scope_type", { enum: ["agent", "project", "project_department"] }).notNull(),
    scopeKey: text("scope_key").notNull(),
    path: text("path").notNull(),
    version: integer("version").notNull(),
    content: text("content").notNull(),
    contentSha256: text("content_sha256").notNull(),
    byteLength: integer("byte_length").notNull(),
    audience: text("audience").notNull(),
    authorAgentId: integer("author_agent_id").notNull().references(() => agents.id),
    sourceThreadId: text("source_thread_id").notNull(),
    deleted: integer("deleted", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("agent_long_term_memories_version_idx").on(t.scopeType, t.scopeKey, t.path, t.version)],
);
