import {
  type AnySQLiteColumn,
  index,
  integer,
  sqliteTable,
  primaryKey,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { autoIncrementId } from "./common";
import { agents } from "./agents";
import { authUsers } from "./identity";
import { projects, projectReports } from "./projects";

export const sdlcArtifacts = sqliteTable(
  "sdlc_artifacts",
  {
    id: autoIncrementId(),
    projectId: integer("project_id").notNull().references(() => projects.id),
    phase: text("phase").notNull(),
    path: text("path").notNull(),
    version: integer("version").notNull(),
    content: text("content").notNull(),
    /**
     * Root-relative path of the on-disk file holding this version's content
     * (`<code>/<phase>/<path>` under the VFS storage root). Null = legacy row whose
     * content lives in the `content` column (or a disk write that fell back).
     */
    storagePath: text("storage_path"),
    contentSha256: text("content_sha256").notNull(),
    byteLength: integer("byte_length").notNull(),
    audience: text("audience"),
    status: text("status", { enum: ["draft", "published"] }).notNull().default("draft"),
    authorAgentId: integer("author_agent_id").notNull().references(() => agents.id),
    sourceThreadId: text("source_thread_id").notNull(),
    publishedReportId: integer("published_report_id").references(() => projectReports.id),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("sdlc_artifacts_version_idx").on(t.projectId, t.phase, t.path, t.version)],
);

/** Phase 3C: isolated, default-off async work ledger. No existing table is repurposed. */
export const agentAsyncTasks = sqliteTable("agent_async_tasks", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull().default("task"),
  parentKey: text("parent_key").notNull(),
  launchKey: text("launch_key").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  bodyHash: text("body_hash").notNull(),
  projectId: integer("project_id"),
  parentAgentId: integer("parent_agent_id"),
  childAgentId: integer("child_agent_id"),
  externalTaskId: text("external_task_id"),
  status: text("status").notNull(),
  version: integer("version").notNull().default(0),
  attempt: integer("attempt").notNull().default(0),
  maxAttempts: integer("max_attempts").notNull().default(3),
  deadlineAt: integer("deadline_at").notNull(),
  claimToken: text("claim_token"),
  claimExpiresAt: integer("claim_expires_at"),
  errorCode: text("error_code"),
  resumeStatus: text("resume_status").notNull().default("none"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  /** Additive durable graph fields; legacy tasks leave these null. */
  parentTaskId: text("parent_task_id").references((): AnySQLiteColumn => agentAsyncTasks.id, { onDelete: "cascade" }),
  runId: text("run_id"),
  threadId: text("thread_id"),
  payloadJson: text("payload_json"),
  resultJson: text("result_json"),
  checkpointJson: text("checkpoint_json"),
  checkpointSeq: integer("checkpoint_seq").notNull().default(0),
}, (t) => [
  uniqueIndex("agent_async_tasks_launch_idx").on(t.parentKey, t.launchKey),
  index("agent_async_tasks_run_idx").on(t.runId),
  index("agent_async_tasks_parent_idx").on(t.parentTaskId, t.status),
  uniqueIndex("agent_async_tasks_idempotency_idx").on(t.parentKey, t.idempotencyKey),
  uniqueIndex("agent_async_tasks_external_id_idx").on(t.externalTaskId),
  index("agent_async_tasks_reconcile_idx").on(t.kind, t.status, t.deadlineAt),
]);

/** The only supported event operation is append; application code must not update or delete. */
export const agentAsyncTaskEvents = sqliteTable("agent_async_task_events", {
  id: autoIncrementId(),
  taskId: text("task_id").notNull().references(() => agentAsyncTasks.id),
  sequence: integer("sequence").notNull(),
  event: text("event").notNull(),
  detail: text("detail").notNull().default(""),
  createdAt: integer("created_at").notNull(),
}, (t) => [uniqueIndex("agent_async_task_events_sequence_idx").on(t.taskId, t.sequence)]);

/**
 * Phase 3D: append-only human gate decisions. A revocation is a new row with
 * `supersedesId`; no application path updates or deletes a decision.
 */
export const phaseGateDecisions = sqliteTable("phase_gate_decisions", {
  id: autoIncrementId(),
  projectId: integer("project_id").notNull().references(() => projects.id),
  phase: text("phase").notNull(),
  decision: text("decision", { enum: ["approved", "rejected", "revoked"] }).notNull(),
  evidenceDigest: text("evidence_digest").notNull(),
  criteriaMethod: text("criteria_method").notNull(),
  evaluationJson: text("evaluation_json", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
  reviewerAgentId: integer("reviewer_agent_id").references(() => agents.id),
  reviewerName: text("reviewer_name"),
  reviewerModelJson: text("reviewer_model_json", { mode: "json" }).$type<Record<string, unknown>>(),
  actorUserId: integer("actor_user_id").notNull().references(() => authUsers.id),
  actorAgentId: integer("actor_agent_id").notNull().references(() => agents.id),
  actorUsername: text("actor_username").notNull(),
  actorName: text("actor_name").notNull(),
  reason: text("reason").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  /** For revoked rows: the prior decision being revoked. No row is mutated. */
  supersedesId: integer("supersedes_id"),
}, (t) => [
  index("phase_gate_decisions_project_phase_idx").on(t.projectId, t.phase),
  index("phase_gate_decisions_digest_idx").on(t.projectId, t.phase, t.evidenceDigest),
  uniqueIndex("phase_gate_decisions_supersedes_idx").on(t.supersedesId),
]);

/**
 * Phase 3D: append-only bounded risk acceptances. Revocation is a separate
 * `entryType: "revocation"` row referencing the acceptance; no UPDATE/DELETE.
 */
export const phaseRiskAcceptances = sqliteTable("phase_risk_acceptances", {
  id: autoIncrementId(),
  entryType: text("entry_type", { enum: ["acceptance", "revocation"] }).notNull(),
  revokesAcceptanceId: integer("revokes_acceptance_id").references((): AnySQLiteColumn => phaseRiskAcceptances.id),
  projectId: integer("project_id").notNull().references(() => projects.id),
  phase: text("phase").notNull(),
  evidenceDigest: text("evidence_digest").notNull(),
  verdict: text("verdict").notNull(),
  criterionId: text("criterion_id").notNull(),
  scopeJson: text("scope_json", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
  reason: text("reason").notNull(),
  actorUserId: integer("actor_user_id").notNull().references(() => authUsers.id),
  actorAgentId: integer("actor_agent_id").notNull().references(() => agents.id),
  actorUsername: text("actor_username").notNull(),
  actorName: text("actor_name").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
}, (t) => [
  index("phase_risk_acceptances_project_phase_idx").on(t.projectId, t.phase),
  index("phase_risk_acceptances_digest_idx").on(t.projectId, t.phase, t.evidenceDigest),
  uniqueIndex("phase_risk_acceptances_revokes_once_idx").on(t.revokesAcceptanceId),
]);

/**
 * Phase 3F: append-only CR workflow status ledger (D-F5(a)).
 * Application code must only insert and read; never UPDATE or DELETE rows.
 */
export const crWorkflowEvents = sqliteTable("cr_workflow_events", {
  id: autoIncrementId(),
  crKey: text("cr_key").notNull(),
  issueNumber: integer("issue_number").notNull(),
  projectId: integer("project_id").notNull().references(() => projects.id),
  sequence: integer("sequence").notNull(),
  stage: text("stage").notNull(),
  eventType: text("event_type").notNull(),
  actorKind: text("actor_kind", { enum: ["human", "child_agent", "system"] }).notNull(),
  actorUserId: integer("actor_user_id").references(() => authUsers.id),
  actorAgentId: integer("actor_agent_id").references(() => agents.id),
  planPath: text("plan_path"),
  planSha256: text("plan_sha256"),
  prHeadSha: text("pr_head_sha"),
  detailJson: text("detail_json", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (t) => [
  uniqueIndex("cr_workflow_events_cr_seq_idx").on(t.crKey, t.sequence),
  index("cr_workflow_events_project_stage_idx").on(t.projectId, t.stage),
]);
