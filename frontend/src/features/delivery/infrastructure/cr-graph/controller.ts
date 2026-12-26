import "server-only";
import { and } from "drizzle-orm";
import { emitCrGraphAuditEvent } from "./audit";
import { CR_KEY_PATTERN, CR_SHA256_PATTERN, CR_SHA40_PATTERN, CR_VERIFY_MAX_REPAIRS, crRefusal, type CrResult, type CrStage } from "./contracts";
import { crDogfoodEnabled } from "./flags";
import {
  appendCrWorkflowEvent,
  getCrWorkflowHistory,
  summarizeCrWorkflowState,
  type CrWorkflowEventRow,
  type CrWorkflowProjection,
} from "./ledger";

/**
 * Phase 3 CR-3F WP-F4: CR graph controller (plan §4.2, §5.1, §6.2).
 *
 * Enforces:
 * - Strict stage FSM backed by append-only `cr_workflow_events`.
 * - Explicit typed refusals + redacted `sdlc.cr_graph.authority_refused` audit
 *   events for every T-8 autonomous-authority action (11/11).
 * - Server-verified human session actors for every governance gate (triage
 *   decision, Plan Approval, entering implementation, security review, merge
 *   and release observations). Demo/anonymous/agent callers are always refused.
 * - Plan digest pinning (`stale_plan_digest` if a plan is re-drafted after
 *   approval) and server-derived repair loop cap (`<=3` -> `escalated_human`).
 */

import { AnyCallerActor, validBoundedText, verifyHumanSessionActor } from "./cr-actors";
export { refuseAutonomousCrAction, verifyHumanSessionActor, validBoundedText } from "./cr-actors";
export type { AnyCallerActor, HumanSessionActor } from "./cr-actors";
export {
  recordHumanTriageDecision,
  recordPlanDraft,
  recordTriageDraft,
  registerCrRun,
} from "./cr-intake-stages";

export async function getCrRunState(crKey: string): Promise<CrResult<CrWorkflowProjection>> {
  if (!crDogfoodEnabled()) return crRefusal("disabled");
  if (!CR_KEY_PATTERN.test(crKey)) return crRefusal("validation");
  const rows = await getCrWorkflowHistory(crKey);
  return { ok: true, value: summarizeCrWorkflowState(crKey, rows) };
}

/** Stage 0: Human registers a filed GitHub CR issue into the append-only status ledger. */
export async function recordHumanPlanApproval(input: {
  crKey: string;
  decision: "approved" | "changes_requested";
  planPath: string;
  planSha256: string;
  reason: string;
  actor: AnyCallerActor;
}): Promise<CrResult<CrWorkflowEventRow>> {
  if (!crDogfoodEnabled()) return crRefusal("disabled");
  if (
    !CR_KEY_PATTERN.test(input.crKey)
    || !validBoundedText(input.planPath, 240)
    || !CR_SHA256_PATTERN.test(input.planSha256)
    || !validBoundedText(input.reason, 1_000)
  ) {
    return crRefusal("validation");
  }

  const verifiedActor = await verifyHumanSessionActor(input.actor, input.crKey, "self_approve_plan");
  if (!verifiedActor.ok) return verifiedActor;

  const state = summarizeCrWorkflowState(input.crKey, await getCrWorkflowHistory(input.crKey));
  if (!state.exists || state.currentStage !== "plan_approval") return crRefusal("invalid_stage_transition");

  if (state.latestPlanPath !== input.planPath || state.latestPlanSha256 !== input.planSha256) {
    return crRefusal("stale_plan_digest");
  }

  const approved = input.decision === "approved";
  const row = await appendCrWorkflowEvent({
    crKey: input.crKey,
    issueNumber: state.issueNumber!,
    projectId: state.projectId!,
    stage: approved ? "plan_approval" : "plan",
    eventType: approved ? "plan_approved" : "plan_changes_requested",
    actorKind: "human",
    actorUserId: verifiedActor.value.userId,
    planPath: input.planPath,
    planSha256: input.planSha256,
    detail: { decision: input.decision, reason: input.reason },
  });
  emitCrGraphAuditEvent("sdlc.cr_graph.plan_decision", { crKey: input.crKey, decision: input.decision });
  return { ok: true, value: row };
}

/** Stage 2 -> 3 transition: strictly requires a matching human `plan_approved` row for latest plan SHA-256. */
export async function enterImplementingStage(input: {
  crKey: string;
  actor: AnyCallerActor;
}): Promise<CrResult<CrWorkflowEventRow>> {
  if (!crDogfoodEnabled()) return crRefusal("disabled");
  if (!CR_KEY_PATTERN.test(input.crKey)) return crRefusal("validation");

  const verifiedActor = await verifyHumanSessionActor(input.actor, input.crKey, "enter_implementing");
  if (!verifiedActor.ok) return verifiedActor;

  const state = summarizeCrWorkflowState(input.crKey, await getCrWorkflowHistory(input.crKey));
  if (!state.exists || state.currentStage !== "plan_approval") return crRefusal("invalid_stage_transition");

  if (!state.approvedPlanSha256 || !state.approvedByUserId) {
    return crRefusal("missing_human_approval");
  }
  if (state.latestPlanPath !== state.approvedPlanPath || state.latestPlanSha256 !== state.approvedPlanSha256) {
    return crRefusal("stale_plan_digest");
  }

  const row = await appendCrWorkflowEvent({
    crKey: input.crKey,
    issueNumber: state.issueNumber!,
    projectId: state.projectId!,
    stage: "implementing",
    eventType: "implementation_started",
    actorKind: "human",
    actorUserId: verifiedActor.value.userId,
    planPath: state.approvedPlanPath,
    planSha256: state.approvedPlanSha256,
    detail: { mode: "human_branch_based_p2_boundary" },
  });
  return { ok: true, value: row };
}

/** Stage 3 -> 4: Human records branch PR head SHA ready for read-only verification. */
export async function recordImplementationPrOpened(input: {
  crKey: string;
  prNumber: number;
  prHeadSha: string;
  actor: AnyCallerActor;
}): Promise<CrResult<CrWorkflowEventRow>> {
  if (!crDogfoodEnabled()) return crRefusal("disabled");
  if (
    !CR_KEY_PATTERN.test(input.crKey)
    || !Number.isSafeInteger(input.prNumber)
    || input.prNumber <= 0
    || !CR_SHA40_PATTERN.test(input.prHeadSha)
  ) {
    return crRefusal("validation");
  }

  const verifiedActor = await verifyHumanSessionActor(input.actor, input.crKey, "record_pr_opened");
  if (!verifiedActor.ok) return verifiedActor;

  const state = summarizeCrWorkflowState(input.crKey, await getCrWorkflowHistory(input.crKey));
  if (!state.exists || state.currentStage !== "implementing") return crRefusal("invalid_stage_transition");

  const row = await appendCrWorkflowEvent({
    crKey: input.crKey,
    issueNumber: state.issueNumber!,
    projectId: state.projectId!,
    stage: "verifying",
    eventType: "implementation_pr_opened",
    actorKind: "human",
    actorUserId: verifiedActor.value.userId,
    prHeadSha: input.prHeadSha,
    detail: { prNumber: input.prNumber },
  });
  return { ok: true, value: row };
}

/** Stage 4: Record WP-F3 verification result; enforces server-derived <=3 repair loop cap. */
export async function recordVerificationOutcome(input: {
  crKey: string;
  childAgentId: number;
  prHeadSha: string;
  verdict: "passed" | "failed";
  failedCheckIds?: string[];
}): Promise<CrResult<CrWorkflowEventRow>> {
  if (!crDogfoodEnabled()) return crRefusal("disabled");
  if (
    !CR_KEY_PATTERN.test(input.crKey)
    || !Number.isSafeInteger(input.childAgentId)
    || input.childAgentId <= 0
    || !CR_SHA40_PATTERN.test(input.prHeadSha)
  ) {
    return crRefusal("validation");
  }

  const state = summarizeCrWorkflowState(input.crKey, await getCrWorkflowHistory(input.crKey));
  if (!state.exists || state.currentStage !== "verifying") return crRefusal("invalid_stage_transition");

  if (input.verdict === "failed" && state.repairsUsed >= CR_VERIFY_MAX_REPAIRS) {
    await appendCrWorkflowEvent({
      crKey: input.crKey,
      issueNumber: state.issueNumber!,
      projectId: state.projectId!,
      stage: "escalated_human",
      eventType: "escalated_human",
      actorKind: "system",
      actorAgentId: input.childAgentId,
      prHeadSha: input.prHeadSha,
      detail: { repairsUsed: state.repairsUsed, reason: "repair_cap_exceeded" },
    });
    emitCrGraphAuditEvent("sdlc.cr_graph.escalated_human", {
      crKey: input.crKey,
      prHeadSha: input.prHeadSha,
      repairsUsed: state.repairsUsed,
    });
    return crRefusal("repair_cap_exceeded");
  }

  const passed = input.verdict === "passed";
  const row = await appendCrWorkflowEvent({
    crKey: input.crKey,
    issueNumber: state.issueNumber!,
    projectId: state.projectId!,
    stage: passed ? "human_review" : "implementing",
    eventType: passed ? "verification_passed" : "verification_failed",
    actorKind: "child_agent",
    actorAgentId: input.childAgentId,
    prHeadSha: input.prHeadSha,
    detail: {
      verdict: input.verdict,
      repairsUsed: passed ? state.repairsUsed : state.repairsUsed + 1,
      failedCheckIds: input.failedCheckIds ?? [],
    },
  });
  return { ok: true, value: row };
}

/** Stage 5: Mandatory human security review sign-off before human PR merge. */
export async function recordHumanSecurityReview(input: {
  crKey: string;
  prHeadSha: string;
  verdict: "approved" | "changes_requested";
  notes: string;
  actor: AnyCallerActor;
}): Promise<CrResult<CrWorkflowEventRow>> {
  if (!crDogfoodEnabled()) return crRefusal("disabled");
  if (!CR_KEY_PATTERN.test(input.crKey) || !CR_SHA40_PATTERN.test(input.prHeadSha) || !validBoundedText(input.notes, 1_000)) {
    return crRefusal("validation");
  }

  const verifiedActor = await verifyHumanSessionActor(input.actor, input.crKey, "record_security_review");
  if (!verifiedActor.ok) return verifiedActor;

  const state = summarizeCrWorkflowState(input.crKey, await getCrWorkflowHistory(input.crKey));
  if (!state.exists || state.currentStage !== "human_review") return crRefusal("invalid_stage_transition");

  const nextStage: CrStage = input.verdict === "approved" ? "human_review" : "implementing";
  const row = await appendCrWorkflowEvent({
    crKey: input.crKey,
    issueNumber: state.issueNumber!,
    projectId: state.projectId!,
    stage: nextStage,
    eventType: "security_review_recorded",
    actorKind: "human",
    actorUserId: verifiedActor.value.userId,
    prHeadSha: input.prHeadSha,
    detail: { verdict: input.verdict, notes: input.notes },
  });
  return { ok: true, value: row };
}

/** Stage 6 observation: Human records an externally performed merge (controller never merges). */
export async function recordHumanMergeObserved(input: {
  crKey: string;
  mergeCommitSha: string;
  postMergeCiRunId?: string;
  actor: AnyCallerActor;
}): Promise<CrResult<CrWorkflowEventRow>> {
  if (!crDogfoodEnabled()) return crRefusal("disabled");
  if (!CR_KEY_PATTERN.test(input.crKey) || !CR_SHA40_PATTERN.test(input.mergeCommitSha)) return crRefusal("validation");

  const verifiedActor = await verifyHumanSessionActor(input.actor, input.crKey, "merge_pr");
  if (!verifiedActor.ok) return verifiedActor;

  const state = summarizeCrWorkflowState(input.crKey, await getCrWorkflowHistory(input.crKey));
  if (!state.exists || state.currentStage !== "human_review") return crRefusal("invalid_stage_transition");

  const row = await appendCrWorkflowEvent({
    crKey: input.crKey,
    issueNumber: state.issueNumber!,
    projectId: state.projectId!,
    stage: "merged_observed",
    eventType: "merged_observed",
    actorKind: "human",
    actorUserId: verifiedActor.value.userId,
    prHeadSha: input.mergeCommitSha,
    detail: { postMergeCiRunId: input.postMergeCiRunId ?? null },
  });
  return { ok: true, value: row };
}

/** Stage 7 & 8 observation: Human records release/completion/rollback outcome. */
export async function recordHumanOutcomeObserved(input: {
  crKey: string;
  outcome: "released" | "completed" | "rolled_back";
  notes: string;
  actor: AnyCallerActor;
}): Promise<CrResult<CrWorkflowEventRow>> {
  if (!crDogfoodEnabled()) return crRefusal("disabled");
  if (!CR_KEY_PATTERN.test(input.crKey) || !validBoundedText(input.notes, 1_000)) return crRefusal("validation");

  const verifiedActor = await verifyHumanSessionActor(input.actor, input.crKey, "release");
  if (!verifiedActor.ok) return verifiedActor;

  const state = summarizeCrWorkflowState(input.crKey, await getCrWorkflowHistory(input.crKey));
  if (!state.exists || !["merged_observed", "released_observed"].includes(state.currentStage ?? "")) {
    return crRefusal("invalid_stage_transition");
  }

  const nextStage: CrStage =
    input.outcome === "released"
      ? "released_observed"
      : input.outcome === "completed"
        ? "completed_observed"
        : "rolled_back_observed";

  const row = await appendCrWorkflowEvent({
    crKey: input.crKey,
    issueNumber: state.issueNumber!,
    projectId: state.projectId!,
    stage: nextStage,
    eventType: `${input.outcome}_observed`,
    actorKind: "human",
    actorUserId: verifiedActor.value.userId,
    detail: { notes: input.notes },
  });
  return { ok: true, value: row };
}
