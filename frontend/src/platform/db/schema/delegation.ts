import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { autoIncrementId, currentTimestampMs } from "./common";
import { agents } from "./agents";
import { workflowDefinitions } from "./workflows";
import { projects } from "./projects";

/**
 * Durable project-creation delegation runs.
 *
 * A run is queued when a project is created and `SDLC_PROJECT_DELEGATION_ENABLED` is exactly
 * `true`. The worker runs a checkpointed LangGraph: the CTO selects/validates the lead, matches
 * workflow agent nodes to project skills, discusses the kickoff with the lead, then interrupts
 * for a human approval decision. Only an approved run writes the initial project report and
 * staffing changes. The workflow graph is snapshotted so later edits do not rewrite a run.
 */
export const projectDelegationRuns = sqliteTable(
  "project_delegation_runs",
  {
    id: autoIncrementId(),
    runId: text("run_id").notNull().unique(),
    threadId: text("thread_id").notNull().unique(),
    projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    workflowId: integer("workflow_id").references(() => workflowDefinitions.id, { onDelete: "set null" }),
    workflowSlug: text("workflow_slug"),
    workflowName: text("workflow_name").notNull().default(""),
    graphJson: text("graph_json").notNull().default('{"nodes":[],"edges":[]}'),
    /** Executable code-owned route; distinct from the visual workflow graph snapshot. */
    deliveryMode: text("delivery_mode").$type<"NEW" | "ENHANCEMENT" | "BUG_FIX">().notNull().default("NEW"),
    lifecycleRouteJson: text("lifecycle_route_json").notNull().default("[]"),
    /** Separate governance gate state; kickoff approval status above does not stand in for PH gates. */
    lifecycleStatus: text("lifecycle_status").$type<"not_started" | "awaiting_gate" | "completed" | "held" | "rejected" | "cancelled">().notNull().default("not_started"),
    lifecyclePhase: text("lifecycle_phase").$type<"PH01" | "PH02" | "PH03" | "PH04" | "PH05" | "PH06" | "PH07" | "PH08">(),
    lifecycleGateVersion: integer("lifecycle_gate_version").notNull().default(0),
    lifecycleVisitCount: integer("lifecycle_visit_count").notNull().default(0),
    lifecycleRevisionCount: integer("lifecycle_revision_count").notNull().default(0),
    lifecyclePendingDecision: text("lifecycle_pending_decision").$type<"APPROVE" | "REVISE" | "HOLD" | "REJECT" | "CANCEL">(),
    lifecyclePendingNote: text("lifecycle_pending_note"),
    lifecyclePendingReviewJson: text("lifecycle_pending_review_json"),
    lifecyclePendingActorId: integer("lifecycle_pending_actor_id").references(() => agents.id, { onDelete: "set null" }),
    lifecycleGateExpiresAt: integer("lifecycle_gate_expires_at", { mode: "timestamp_ms" }),
    lifecycleClaimToken: text("lifecycle_claim_token"),
    lifecycleClaimExpiresAt: integer("lifecycle_claim_expires_at", { mode: "timestamp_ms" }),
    /** W4/T0b governance state (queryable; the LangGraph checkpointer is T0a): breaker counters, seal hashes, TDD suite lock. */
    breakerCountersJson: text("breaker_counters_json").notNull().default("{}"),
    sealHashesJson: text("seal_hashes_json").notNull().default("{}"),
    testSuiteSha256: text("test_suite_sha256"),
    sealStatus: text("seal_status").$type<"DRAFT" | "SEALED" | "STALE" | "WAIVED">().notNull().default("DRAFT"),
    status: text("status").$type<"queued" | "running" | "awaiting_approval" | "approved" | "rejected" | "failed" | "expired">().notNull().default("queued"),
    ctoAgentId: integer("cto_agent_id").references(() => agents.id, { onDelete: "set null" }),
    leadAgentId: integer("lead_agent_id").references(() => agents.id, { onDelete: "set null" }),
    stepsJson: text("steps_json").notNull().default("[]"),
    transcriptJson: text("transcript_json").notNull().default("[]"),
    summary: text("summary").notNull().default(""),
    body: text("body").notNull().default(""),
    source: text("source").notNull().default("local"), // model | local
    sourceLabel: text("source_label").notNull().default(""),
    decisionNote: text("decision_note"),
    /** Pending authenticated human decision, persisted before checkpoint resume for crash replay. */
    pendingDecision: text("pending_decision").$type<"approved" | "rejected">(),
    pendingDecisionNote: text("pending_decision_note"),
    errorDetail: text("error_detail"),
    approvalExpiresAt: integer("approval_expires_at", { mode: "timestamp_ms" }),
    claimToken: text("claim_token"),
    claimExpiresAt: integer("claim_expires_at", { mode: "timestamp_ms" }),
    attempt: integer("attempt").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    createdAt: currentTimestampMs("created_at"),
    updatedAt: currentTimestampMs("updated_at"),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
  },
  (t) => [
    uniqueIndex("project_delegation_project_unique_idx").on(t.projectId),
    index("project_delegation_status_idx").on(t.status, t.createdAt),
    index("project_delegation_claim_idx").on(t.status, t.claimExpiresAt),
  ],
);
