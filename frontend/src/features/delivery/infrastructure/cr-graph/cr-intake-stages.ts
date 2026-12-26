/**
 * CR-graph intake stages (extracted from `controller.ts`): run
 * registration through plan drafting, before human plan approval.
 */
import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { projects } from "@/platform/db/schema/index";
import { emitCrGraphAuditEvent } from "./audit";
import { CR_KEY_PATTERN, CR_SHA256_PATTERN, CR_SHA40_PATTERN, crRefusal, type CrResult, type CrStage } from "./contracts";
import { crDogfoodEnabled } from "./flags";
import { appendCrWorkflowEvent, getCrWorkflowHistory, summarizeCrWorkflowState, type CrWorkflowEventRow } from "./ledger";
import { AnyCallerActor, validBoundedText, verifyHumanSessionActor } from "./cr-actors";

export async function registerCrRun(input: {
  crKey: string;
  issueNumber: number;
  projectId: number;
  baselineSha: string;
  branch: string;
  actor: AnyCallerActor;
}): Promise<CrResult<CrWorkflowEventRow>> {
  if (!crDogfoodEnabled()) return crRefusal("disabled");
  if (
    !CR_KEY_PATTERN.test(input.crKey)
    || !Number.isSafeInteger(input.issueNumber)
    || input.issueNumber <= 0
    || !Number.isSafeInteger(input.projectId)
    || input.projectId <= 0
    || !CR_SHA40_PATTERN.test(input.baselineSha)
    || !validBoundedText(input.branch, 160)
  ) {
    return crRefusal("validation");
  }

  const verifiedActor = await verifyHumanSessionActor(input.actor, input.crKey, "register_cr_run");
  if (!verifiedActor.ok) return verifiedActor;

  const { db } = await import("@/platform/db/client");
  const [proj] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, input.projectId), isNull(projects.archivedAt)))
    .limit(1);
  if (!proj) return crRefusal("validation");

  const existing = await getCrWorkflowHistory(input.crKey);
  if (existing.length > 0) return crRefusal("invalid_stage_transition");

  const row = await appendCrWorkflowEvent({
    crKey: input.crKey,
    issueNumber: input.issueNumber,
    projectId: input.projectId,
    stage: "intake",
    eventType: "intake_registered",
    actorKind: "human",
    actorUserId: verifiedActor.value.userId,
    detail: { baselineSha: input.baselineSha, branch: input.branch },
  });
  emitCrGraphAuditEvent("sdlc.cr_graph.intake_registered", { crKey: input.crKey, issueNumber: input.issueNumber });
  return { ok: true, value: row };
}

/** Stage 1: Record an advisory triage draft produced by WP-F1. */

export async function recordTriageDraft(input: {
  crKey: string;
  childAgentId: number;
  size: "S" | "M" | "L" | "XL";
  risk: "low" | "medium" | "high";
  verdict: "proceed" | "needs-info" | "decline";
}): Promise<CrResult<CrWorkflowEventRow>> {
  if (!crDogfoodEnabled()) return crRefusal("disabled");
  if (!CR_KEY_PATTERN.test(input.crKey) || !Number.isSafeInteger(input.childAgentId) || input.childAgentId <= 0) {
    return crRefusal("validation");
  }
  const state = summarizeCrWorkflowState(input.crKey, await getCrWorkflowHistory(input.crKey));
  if (!state.exists || !["intake", "triage", "needs_info"].includes(state.currentStage ?? "")) {
    return crRefusal("invalid_stage_transition");
  }

  const row = await appendCrWorkflowEvent({
    crKey: input.crKey,
    issueNumber: state.issueNumber!,
    projectId: state.projectId!,
    stage: "triage",
    eventType: "triage_drafted",
    actorKind: "child_agent",
    actorAgentId: input.childAgentId,
    detail: { size: input.size, risk: input.risk, verdict: input.verdict },
  });
  return { ok: true, value: row };
}

/** Human Gate #1: Human posts triage to GitHub and records proceed / needs_info / decline. */

export async function recordHumanTriageDecision(input: {
  crKey: string;
  decision: "proceed" | "needs_info" | "decline";
  reason: string;
  actor: AnyCallerActor;
}): Promise<CrResult<CrWorkflowEventRow>> {
  if (!crDogfoodEnabled()) return crRefusal("disabled");
  if (!CR_KEY_PATTERN.test(input.crKey) || !validBoundedText(input.reason, 1_000)) return crRefusal("validation");

  const verifiedActor = await verifyHumanSessionActor(input.actor, input.crKey, "approve_scope");
  if (!verifiedActor.ok) return verifiedActor;

  const state = summarizeCrWorkflowState(input.crKey, await getCrWorkflowHistory(input.crKey));
  if (!state.exists || state.currentStage !== "triage") return crRefusal("invalid_stage_transition");

  const nextStage: CrStage =
    input.decision === "proceed" ? "plan" : input.decision === "needs_info" ? "needs_info" : "declined";

  const row = await appendCrWorkflowEvent({
    crKey: input.crKey,
    issueNumber: state.issueNumber!,
    projectId: state.projectId!,
    stage: nextStage,
    eventType: "triage_decided",
    actorKind: "human",
    actorUserId: verifiedActor.value.userId,
    detail: { decision: input.decision, reason: input.reason },
  });
  emitCrGraphAuditEvent("sdlc.cr_graph.triage_decided", { crKey: input.crKey, decision: input.decision, nextStage });
  return { ok: true, value: row };
}

/** Stage 2: Record a governed plan/ADR draft (never constitutes Plan Approval). */

export async function recordPlanDraft(input: {
  crKey: string;
  childAgentId: number;
  planPath: string;
  planSha256: string;
  toolRequestId: string;
}): Promise<CrResult<CrWorkflowEventRow>> {
  if (!crDogfoodEnabled()) return crRefusal("disabled");
  if (
    !CR_KEY_PATTERN.test(input.crKey)
    || !Number.isSafeInteger(input.childAgentId)
    || input.childAgentId <= 0
    || !validBoundedText(input.planPath, 240)
    || !CR_SHA256_PATTERN.test(input.planSha256)
    || !validBoundedText(input.toolRequestId, 128)
  ) {
    return crRefusal("validation");
  }

  const state = summarizeCrWorkflowState(input.crKey, await getCrWorkflowHistory(input.crKey));
  if (!state.exists || !["plan", "plan_approval"].includes(state.currentStage ?? "")) {
    return crRefusal("invalid_stage_transition");
  }

  const row = await appendCrWorkflowEvent({
    crKey: input.crKey,
    issueNumber: state.issueNumber!,
    projectId: state.projectId!,
    stage: "plan_approval",
    eventType: "plan_drafted",
    actorKind: "child_agent",
    actorAgentId: input.childAgentId,
    planPath: input.planPath,
    planSha256: input.planSha256,
    detail: { toolRequestId: input.toolRequestId },
  });
  return { ok: true, value: row };
}

/** Human Gate #2: Explicit human Plan Approval bound to exact `(planPath, planSha256)`. */
