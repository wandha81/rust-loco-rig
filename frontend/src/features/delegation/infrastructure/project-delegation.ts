import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { Command, interrupt } from "@langchain/langgraph";
import { db } from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { isRank, rankLevel, type Rank } from "@/shared/rank";;
import { PROJECT_DELEGATION_DEFAULT_WORKFLOW_SLUG, PROJECT_DELEGATION_PRIORITY1_WORKFLOW_SLUG, defaultDelegationWorkflowSlugFor } from "@/features/workflows";
import { isDeliveryMode, lifecycleRouteFor, type DeliveryMode } from "../domain/lifecycle";
import { resolveGateDecision } from "../domain/gate-decision";
import { claimProjectDelegationDecision, expireProjectDelegationGate } from "./gate-claim";
import { getProjectDelegation } from "./delegation-read-model";
import type { ProjectDelegationDocument, ProjectDelegationDTO, ProjectDelegationLine, ProjectDelegationStep } from "./delegation-read-model";
import { ensureWorkflowSeed } from "@/features/workflows/server/definition-actions";
import { logDelegationError } from "./operational-log";
import { projectDelegationEnabled } from "@/platform/config/delegation";
export { projectDelegationEnabled };
export {
  configuredDelegationWorkflow,
  getProjectDelegation,
  getProjectDelegationForProject,
  listProjectDelegations,
} from "./delegation-read-model";
export type {
  ConfiguredDelegationWorkflow,
  ProjectDelegationDocument,
  ProjectDelegationDTO,
  ProjectDelegationLine,
  ProjectDelegationStatus,
  ProjectDelegationStep,
} from "./delegation-read-model";
/**
 * Durable project-creation delegation.
 *
 * The flag is an exact literal and defaults off. When enabled, creating a project (from the
 * dashboard action or the `rimora.projects.create` tool) queues one durable run. A worker executes
 * a checkpointed LangGraph: the CTO validates/selects the lead, workflow agent nodes are matched
 * to project skills, the CTO and lead hold a bounded A2A discussion, and a human approves or
 * rejects the generated kickoff document before any report or staffing write happens.
 *
 * The default workflow is priority-aware: a new **priority level 1** (critical) project follows
 * the full gated multi-agent IT project assistant; every other priority uses the SDLC flow.
 */
export {
  PROJECT_DELEGATION_DEFAULT_WORKFLOW_SLUG,
  PROJECT_DELEGATION_PRIORITY1_WORKFLOW_SLUG,
  defaultDelegationWorkflowSlugFor,
};
import { opaqueId } from "./project-delegation-plan";
import { ownerPrincipal, resolveWorkflow } from "./project-delegation-load";
import { buildProjectDelegationGraph, persistApproved } from "./project-delegation-graph";
import { CLAIM_LEASE_MS, autoChainUnifiedLifecycle, claimDelegationRun, projectRunsUnifiedGraph, resetStaleDelegationClaims } from "./project-delegation-lifecycle";
import type { DelegationProcessResult } from "./project-delegation-lifecycle";
export { PROJECT_DELEGATION_APPROVAL_DAYS } from "./project-delegation-graph";

export async function queueProjectDelegation(input: {
  projectId: number;
  workflowId?: number | null;
  /** Explicit delivery mode. Omitted legacy callers use NEW; models never select this value. */
  deliveryMode?: DeliveryMode;
  actorId?: number | null;
  actorName?: string;
}): Promise<{ queued: boolean; runId?: string; reason?: string }> {
  if (!projectDelegationEnabled()) return { queued: false, reason: "disabled" };
  if (!Number.isSafeInteger(input.projectId) || input.projectId <= 0) return { queued: false, reason: "invalid_project" };
  if (input.deliveryMode !== undefined && !isDeliveryMode(input.deliveryMode)) return { queued: false, reason: "invalid_mode" };
  const deliveryMode = input.deliveryMode ?? "NEW";
  const lifecycleRoute = lifecycleRouteFor(deliveryMode);
  const [project] = await db.select({ id: s.projects.id, priorityLevel: s.projects.priorityLevel }).from(s.projects)
    .where(and(eq(s.projects.id, input.projectId), isNull(s.projects.archivedAt))).limit(1);
  if (!project) return { queued: false, reason: "project_not_found" };
  const principal = await ownerPrincipal();
  if (!principal) return { queued: false, reason: "owner_not_available" };
  await ensureWorkflowSeed();
  // With no explicit choice the default workflow follows the project's priority level:
  // priority 1 (critical) gets the full gated multi-agent assistant, everything else the SDLC flow.
  const workflow = await resolveWorkflow(input.workflowId ?? null, project.priorityLevel);
  if (!workflow) return { queued: false, reason: "workflow_not_found" };
  const runId = opaqueId();
  const threadId = opaqueId();
  const [inserted] = await db.insert(s.projectDelegationRuns).values({
    runId,
    threadId,
    projectId: input.projectId,
    workflowId: workflow.id,
    workflowSlug: workflow.slug,
    workflowName: workflow.name,
    graphJson: JSON.stringify(workflow.graph),
    deliveryMode,
    lifecycleRouteJson: JSON.stringify(lifecycleRoute),
    status: "queued",
    maxAttempts: 3,
  }).onConflictDoNothing({ target: s.projectDelegationRuns.projectId }).returning({ runId: s.projectDelegationRuns.runId });
  if (inserted) {
    await db.insert(s.projectActivity).values({
      projectId: input.projectId,
      actorId: input.actorId ?? principal.agentId,
      actorName: input.actorName ?? "System",
      action: "delegation_queued",
      detail: `Queued durable delegation using workflow "${workflow.name}".`,
    });
    return { queued: true, runId: inserted.runId };
  }
  const [existing] = await db.select({ runId: s.projectDelegationRuns.runId }).from(s.projectDelegationRuns)
    .where(eq(s.projectDelegationRuns.projectId, input.projectId)).limit(1);
  return existing ? { queued: true, runId: existing.runId, reason: "deduplicated" } : { queued: false, reason: "conflict" };
}

async function executeDelegationRun(
  claimed: typeof s.projectDelegationRuns.$inferSelect,
  claimToken: string,
): Promise<DelegationProcessResult> {
  try {
    const graph = buildProjectDelegationGraph();
    let result: unknown = await graph.invoke(
      { runId: claimed.runId, projectId: claimed.projectId },
      { configurable: { thread_id: claimed.threadId } },
    );
    let interrupted = Boolean((result as { __interrupt__?: unknown }).__interrupt__);
    if (interrupted && await projectRunsUnifiedGraph(claimed.projectId)) {
      // One-click Play run (auto-chain, unified-template projects only): the kickoff
      // graph's only interrupt is the approval HITL. Mirror the manual Approve path —
      // record the decision claim first (`persistApproved` only commits when
      // pendingDecision=approved exists), then resume with the same note so the VFS
      // project-start documents are written — and continue into the PH lifecycle below,
      // which stops at Gate 1. A failed auto-approve falls back to the manual gate.
      const autoNote = "Auto-approved by the one-click Play run.";
      let decisionClaim: string | null = null;
      try {
        decisionClaim = await claimProjectDelegationDecision({
          runId: claimed.id, decision: "approved", note: autoNote,
          now: new Date(), leaseMs: CLAIM_LEASE_MS,
        });
        if (decisionClaim) {
          result = await graph.invoke(
            new Command({ resume: { decision: "approved", note: autoNote } }),
            { configurable: { thread_id: claimed.threadId } },
          );
          interrupted = Boolean((result as { __interrupt__?: unknown }).__interrupt__);
        }
      } catch (error) {
        logDelegationError("kickoff auto-approve failed; falling back to the manual gate", error);
        if (decisionClaim) {
          // Free the decision lease (pendingDecision stays, so the same decision can be
          // retried) — a manual Approve must not be blocked behind a failed auto-claim.
          await db.update(s.projectDelegationRuns)
            .set({ claimToken: null, claimExpiresAt: null, updatedAt: new Date() })
            .where(and(eq(s.projectDelegationRuns.id, claimed.id), eq(s.projectDelegationRuns.claimToken, decisionClaim)))
            .catch(() => undefined);
        }
      }
      if (interrupted) {
        // Trust the row over the invoke result: the approval commits inside persistApproved,
        // and a transient lock on the resume's final checkpoint write afterwards must not
        // strand an approved run as "still at the manual gate".
        const [fresh] = await db.select({ status: s.projectDelegationRuns.status })
          .from(s.projectDelegationRuns).where(eq(s.projectDelegationRuns.id, claimed.id)).limit(1);
        if (fresh?.status === "approved") interrupted = false;
      }
    }
    await db.update(s.projectDelegationRuns).set({
      claimToken: null,
      claimExpiresAt: null,
      updatedAt: new Date(),
      ...(interrupted ? { status: "awaiting_approval" as const } : {}),
    }).where(and(eq(s.projectDelegationRuns.id, claimed.id), eq(s.projectDelegationRuns.claimToken, claimToken)));
    if (!interrupted) await autoChainUnifiedLifecycle(claimed);
    return { claimed: true, completed: !interrupted, interrupted, runId: claimed.runId };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 400) : "project delegation worker failed";
    const exhausted = claimed.attempt + 1 >= claimed.maxAttempts;
    await db.update(s.projectDelegationRuns).set({
      status: exhausted ? "failed" : "queued",
      errorDetail: message,
      claimToken: null,
      claimExpiresAt: null,
      updatedAt: new Date(),
    }).where(and(eq(s.projectDelegationRuns.id, claimed.id), eq(s.projectDelegationRuns.claimToken, claimToken)));
    return { claimed: true, completed: false, runId: claimed.runId, code: exhausted ? "failed" : "retry" };
  }
}
export async function processNextProjectDelegation(workerId = "node-worker"): Promise<DelegationProcessResult> {
  if (!projectDelegationEnabled()) return { claimed: false, completed: false, code: "disabled" };
  if (!/^[A-Za-z0-9._:-]{1,80}$/.test(workerId)) return { claimed: false, completed: false, code: "validation" };
  await resetStaleDelegationClaims();

  const [candidate] = await db.select({ id: s.projectDelegationRuns.id }).from(s.projectDelegationRuns)
    .where(eq(s.projectDelegationRuns.status, "queued"))
    .orderBy(asc(s.projectDelegationRuns.createdAt), asc(s.projectDelegationRuns.id))
    .limit(1);
  if (!candidate) return { claimed: false, completed: false };

  const claim = await claimDelegationRun(candidate.id);
  if (!claim) return { claimed: false, completed: false };
  return executeDelegationRun(claim.row, claim.claimToken);
}

/**
 * Execute one specific delegation run right now — the Play/Continue button on the project
 * detail page. Unlike `processNextProjectDelegation` (which claims the oldest queued run for
 * the background worker), this targets the project's own run: the CTO and the lead bot then
 * work through the planned steps with real provider calls exactly as the worker would,
 * stopping at the human approval gate. A `running` row with a lost claim (crash mid-write) is
 * requeued first; a live claim means another executor owns the run and this returns `busy`.
 */
export async function processProjectDelegationRun(
  runId: string,
  workerId = "staff-console",
): Promise<DelegationProcessResult> {
  if (!projectDelegationEnabled()) return { claimed: false, completed: false, code: "disabled" };
  if (typeof runId !== "string" || !runId) return { claimed: false, completed: false, code: "missing" };
  if (!/^[A-Za-z0-9._:-]{1,80}$/.test(workerId)) return { claimed: false, completed: false, code: "validation" };
  await resetStaleDelegationClaims();

  const [row] = await db.select().from(s.projectDelegationRuns)
    .where(eq(s.projectDelegationRuns.runId, runId))
    .limit(1);
  if (!row) return { claimed: false, completed: false, code: "missing" };
  if (row.status === "awaiting_approval") {
    return { claimed: false, completed: false, runId, code: "awaiting_approval" };
  }
  if (row.status !== "queued" && row.status !== "running") {
    return { claimed: false, completed: false, runId, code: row.status };
  }
  if (row.status === "running") {
    const liveClaim = row.claimToken !== null && row.claimExpiresAt !== null && row.claimExpiresAt.getTime() > Date.now();
    if (liveClaim) return { claimed: false, completed: false, runId, code: "busy" };
    await db.update(s.projectDelegationRuns).set({
      status: "queued",
      claimToken: null,
      claimExpiresAt: null,
      updatedAt: new Date(),
    }).where(and(eq(s.projectDelegationRuns.id, row.id), eq(s.projectDelegationRuns.status, "running")));
  }
  const claim = await claimDelegationRun(row.id);
  if (!claim) return { claimed: false, completed: false, runId, code: "busy" };
  return executeDelegationRun(claim.row, claim.claimToken);
}
export async function resumeProjectDelegation(
  input: { runId: string; decision: "approved" | "rejected"; note?: string },
): Promise<{ ok: true; run: ProjectDelegationDTO } | { ok: false; error: string }> {
  if (!projectDelegationEnabled()) return { ok: false, error: "Project delegation is disabled." };
  if (typeof input.runId !== "string" || !input.runId) return { ok: false, error: "Unknown delegation run." };
  const [run] = await db.select().from(s.projectDelegationRuns).where(eq(s.projectDelegationRuns.runId, input.runId)).limit(1);
  if (!run) return { ok: false, error: "That delegation run no longer exists." };
  if (run.status !== "awaiting_approval") return { ok: false, error: `This delegation is already ${run.status.replace(/_/g, " ")}.` };
  // Re-read the live project before accepting a previously displayed gate decision. Staff
  // authentication is checked by the server action; archived/deleted projects cannot resume.
  const [project] = await db.select({ id: s.projects.id }).from(s.projects)
    .where(and(eq(s.projects.id, run.projectId), isNull(s.projects.archivedAt))).limit(1);
  if (!project) return { ok: false, error: "The project is no longer available for a delegation decision." };
  if (await expireProjectDelegationGate(run.id, run.approvalExpiresAt, new Date())) {
    return { ok: false, error: "The approval window for this delegation has closed." };
  }
  const resolution = resolveGateDecision({
    requested: input.decision,
    requestedNote: input.note,
    pending: run.pendingDecision,
    pendingNote: run.pendingDecisionNote,
  });
  if (!resolution.ok) {
    return { ok: false, error: resolution.reason === "conflicting_pending_decision"
      ? "A different decision is already pending; refresh the delegation before retrying."
      : "Choose approve or reject." };
  }
  const decisionNote = resolution.note;
  const decisionClaim = await claimProjectDelegationDecision({
    runId: run.id,
    decision: input.decision,
    note: decisionNote,
    now: new Date(),
    leaseMs: CLAIM_LEASE_MS,
  });
  if (!decisionClaim) return { ok: false, error: "A decision is already being recorded. Refresh and try again." };
  try {
    const graph = buildProjectDelegationGraph();
    await graph.invoke(
      new Command({ resume: { decision: input.decision, note: decisionNote } }),
      { configurable: { thread_id: run.threadId } },
    );
    const updated = await getProjectDelegation(input.runId);
    if (!updated) return { ok: false, error: "The delegation run could not be reloaded." };
    if (updated.status !== input.decision) {
      await db.update(s.projectDelegationRuns).set({ claimToken: null, claimExpiresAt: null, updatedAt: new Date() })
        .where(and(eq(s.projectDelegationRuns.id, run.id), eq(s.projectDelegationRuns.claimToken, decisionClaim)));
      return { ok: false, error: "The saved decision has not reached a terminal state; retry the same decision." };
    }
    // Manual-approve fallback of the one-click auto-chain: a kickoff approved through
    // this path (e.g. the Play chain failed earlier) also continues into the unified
    // PH lifecycle so the operator lands at Gate 1 either way.
    if (input.decision === "approved") await autoChainUnifiedLifecycle(run);
    return { ok: true, run: updated };
  } catch (error) {
    await db.update(s.projectDelegationRuns).set({ claimToken: null, claimExpiresAt: null, updatedAt: new Date() })
      .where(and(eq(s.projectDelegationRuns.id, run.id), eq(s.projectDelegationRuns.claimToken, decisionClaim)));
    logDelegationError("resumeProjectDelegation failed", error);
    return { ok: false, error: "The delegation decision could not be recorded. Please try again." };
  }
}
