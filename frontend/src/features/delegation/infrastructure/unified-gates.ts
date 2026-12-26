import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { interrupt } from "@langchain/langgraph";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { transitionLifecycleGate, type LifecycleGateDecision, type LifecycleProgress } from "../domain/lifecycle";
import { validatePhaseGateReview } from "../domain/phase-policy";
import {
  SUPERVISOR_CONTEXT_FOR_PHASE, extractSealedSuiteHash, resealScopeFor,
  classifyDefect, defectRoute, type BreakerKind, type DefectClass,
} from "../domain/unified-delegation";
import { computeSealHash } from "./seal";
import { recordApproval } from "./approval-ledger";
import { storeArtifactFile } from "@/features/delivery/server/harness-actions";
import { GATE_TTL_MS, sha, type UnifiedDelegationState } from "./unified-state";
import type { DelegationPhase } from "../domain/lifecycle";

/* ----------------------------------------- gate nodes -------------------------------------- */

export async function gateHitl(state: UnifiedDelegationState): Promise<Partial<UnifiedDelegationState>> {
  const resumed = interrupt<unknown, Record<string, unknown>>({
    kind: "unified_gate",
    gateId: `${state.phase}-GATE`,
    workflow: state.workflow,
    phase: state.phase,
    gateVersion: state.gateVersion,
    summary: state.summary,
    artifactHash: state.artifactHash,
    testSuiteSha256: state.testSuiteSha256,
    evidenceStatus: state.evidenceStatus,
    supervisorContext: SUPERVISOR_CONTEXT_FOR_PHASE[state.phase],
  });
  const record = (resumed && typeof resumed === "object") ? resumed as Record<string, unknown> : {};
  return {
    decision: (["APPROVE", "REVISE", "HOLD", "REJECT", "CANCEL"].includes(String(record.decision)) ? record.decision : "HOLD") as LifecycleGateDecision,
    note: typeof record.note === "string" ? record.note.slice(0, 500) : "",
    actorId: typeof record.actorId === "number" && Number.isSafeInteger(record.actorId) ? record.actorId : null,
    actorRole: typeof record.actorRole === "string" ? record.actorRole.slice(0, 80) : "",
    claimToken: typeof record.claimToken === "string" ? record.claimToken : null,
    evidenceReferences: Array.isArray(record.evidenceReferences)
      ? (record.evidenceReferences.filter((v): v is string => typeof v === "string")).slice(0, 12) : [],
    acknowledgedCriteria: Array.isArray(record.acknowledgedCriteria)
      ? (record.acknowledgedCriteria.filter((v): v is string => typeof v === "string")).slice(0, 16) : [],
  };
}

export function gateNormalize(state: UnifiedDelegationState): Partial<UnifiedDelegationState> {
  // Re-validate the server-side review contract inside the graph (defense in depth):
  // the runner validated before claiming, but the checkpoint must not trust it blindly.
  const review = validatePhaseGateReview(state.phase, {
    acknowledgedCriteria: state.acknowledgedCriteria,
    evidenceReferences: state.evidenceReferences,
  });
  return { evidenceReviewed: review.ok, decision: review.ok ? state.decision : (state.decision === "APPROVE" ? "HOLD" : state.decision) };
}

function breakerKindFor(phase: DelegationPhase): BreakerKind | null {
  if (phase === "PH04") return "code";
  if (phase === "PH05") return "qa";
  if (phase === "PH03") return "defect";
  return null;
}

export async function gateTransition(state: UnifiedDelegationState): Promise<Partial<UnifiedDelegationState>> {
  const decision = (state.decision ?? "HOLD") as LifecycleGateDecision;
  const current: LifecycleProgress = {
    status: "awaiting_gate", route: state.route, phase: state.phase,
    gateVersion: state.gateVersion, visits: state.visits, revisions: state.revisions,
  };
  let transition = transitionLifecycleGate({
    mode: state.mode, current, expectedPhase: state.phase, expectedVersion: state.gateVersion,
    decision, evidenceReviewed: state.evidenceReviewed,
  });
  let effectiveDecision = decision;
  if (!transition.ok) {
    effectiveDecision = "HOLD";
    transition = transitionLifecycleGate({
      mode: state.mode, current, expectedPhase: state.phase, expectedVersion: state.gateVersion,
      decision: "HOLD", evidenceReviewed: false,
    });
  }
  if (!transition.ok) throw new Error(`unified gate transition refused: ${transition.reason}`);
  const next = transition.progress;

  const counters = { ...state.counters };
  const breakerKind = breakerKindFor(state.phase);
  if (effectiveDecision === "REVISE" && breakerKind) {
    const key = breakerKind;
    counters[key] = (counters[key] ?? 0) + 1;
  }
  // Defect routing on PH03/PH05 revise (W3): classify from note/summary, record route.
  let defect: { defectClass: DefectClass; route: string } | null = null;
  if (effectiveDecision === "REVISE" && (state.phase === "PH03" || state.phase === "PH05")) {
    const defectClass = classifyDefect({ summary: `${state.note} ${state.summary}` });
    defect = { defectClass, route: defectRoute(defectClass, counters.defect ?? 1) };
    if (defect.route === "HOLD" && next.status === "awaiting_gate") {
      counters.defect = (counters.defect ?? 0) + 1;
    }
  }

  const extractedSuite = extractSealedSuiteHash(state.evidenceReferences);
  const testSuiteSha256 = extractedSuite ?? state.testSuiteSha256;
  const seals = { ...state.seals };
  let sealStatus = state.sealStatus;
  let sealHash: string | null = null;
  if (effectiveDecision === "APPROVE") {
    sealHash = computeSealHash({
      gateId: `${state.phase}-GATE`, artifactHash: state.artifactHash || sha(state.summary),
      testSuiteSha256, decision: "APPROVE",
    });
    seals[state.phase] = sealHash;
    if (state.phase === "PH03") sealStatus = testSuiteSha256 ? "SEALED" : "DRAFT";
  }
  if (effectiveDecision === "HOLD") sealStatus = testSuiteSha256 && sealStatus === "SEALED" ? "STALE" : sealStatus;

  const now = new Date();
  // SealIngest (RAG write path): sealed gates persist a hash-only artifact. The file is
  // stored BEFORE the transaction so no disk I/O happens while the write lock is held;
  // a failed store falls back to the legacy row copy, and a CAS-refused transaction
  // merely leaves an orphan file that the retry overwrites.
  let sealBody: string | null = null;
  let sealStoragePath: string | null = null;
  if (effectiveDecision === "APPROVE" && sealHash && state.actorId) {
    sealBody = JSON.stringify({ gateId: `${state.phase}-GATE`, sealHash, artifactHash: state.artifactHash, testSuiteSha256, workflow: state.workflow });
    const [sealProject] = await db.select({ code: s.projects.code }).from(s.projects)
      .where(eq(s.projects.id, state.projectId)).limit(1);
    sealStoragePath = sealProject
      ? await storeArtifactFile(sealProject.code, state.phase, `unified-seals/${state.phase}-GATE.json`, sealBody)
      : null;
  }
  await db.transaction(async (tx) => {
    const [updated] = await tx.update(s.projectDelegationRuns).set({
      lifecycleStatus: next.status, lifecyclePhase: next.phase,
      lifecycleGateVersion: next.gateVersion, lifecycleVisitCount: next.visits, lifecycleRevisionCount: next.revisions,
      lifecyclePendingDecision: null, lifecyclePendingNote: null, lifecyclePendingReviewJson: null, lifecyclePendingActorId: null,
      lifecycleGateExpiresAt: next.status === "awaiting_gate" ? new Date(now.getTime() + GATE_TTL_MS) : null,
      lifecycleClaimToken: null, lifecycleClaimExpiresAt: null,
      breakerCountersJson: JSON.stringify(counters), sealHashesJson: JSON.stringify(seals),
      testSuiteSha256, sealStatus: sealStatus as "DRAFT" | "SEALED" | "STALE" | "WAIVED",
      updatedAt: now,
    }).where(and(
      eq(s.projectDelegationRuns.id, state.runRowId),
      eq(s.projectDelegationRuns.lifecycleStatus, "awaiting_gate"),
      eq(s.projectDelegationRuns.lifecyclePhase, state.phase),
      eq(s.projectDelegationRuns.lifecycleGateVersion, state.gateVersion),
      eq(s.projectDelegationRuns.lifecycleClaimToken, state.claimToken ?? ""),
    )).returning({ id: s.projectDelegationRuns.id });
    if (!updated) throw new Error("unified gate changed before the decision was recorded (CAS refused)");

    const [checkpoint] = await tx.select({ checkpointId: s.deepagentCheckpoints.checkpointId })
      .from(s.deepagentCheckpoints).where(eq(s.deepagentCheckpoints.threadId, state.threadId))
      .orderBy(desc(s.deepagentCheckpoints.createdAt)).limit(1);
    await recordApproval({
      gateId: `${state.phase}-GATE`,
      threadId: state.threadId,
      checkpointId: checkpoint?.checkpointId ?? null,
      approverId: state.actorId,
      approverRole: state.actorRole || "ceo-owner",
      decision: effectiveDecision,
      artifactHashes: {
        artifact: state.artifactHash || sha(state.summary),
        ...(sealHash ? { seal: sealHash } : {}),
        ...(testSuiteSha256 ? { testSuiteSha256 } : {}),
        ...(defect ? { defectClass: defect.defectClass, defectRoute: defect.route } : {}),
      },
      justification: state.note || null,
    }, tx);

    await tx.insert(s.projectActivity).values({
      projectId: state.projectId,
      actorId: state.actorId,
      actorName: state.actorRole || "CEO (owner)",
      action: `lifecycle_${effectiveDecision.toLowerCase()}`,
      detail: JSON.stringify({ phase: state.phase, decision: effectiveDecision, note: state.note || null, workflow: state.workflow, unifiedGraph: true, ...(defect ? { defect } : {}) }),
    });

    if (sealBody !== null && sealHash && state.actorId) {
      await tx.insert(s.sdlcArtifacts).values({
        projectId: state.projectId, phase: state.phase, path: `/unified-seals/${state.phase}-GATE.json`,
        version: state.gateVersion, content: sealStoragePath ? "" : sealBody, storagePath: sealStoragePath,
        contentSha256: sealHash, byteLength: new TextEncoder().encode(sealBody).byteLength,
        authorAgentId: state.actorId, sourceThreadId: state.threadId, createdAt: now.getTime(),
      }).onConflictDoNothing();
    }
  });
  const outcome = next.status === "awaiting_gate" ? "next" : next.status;
  return {
    counters, seals, testSuiteSha256, sealStatus,
    phase: (next.phase ?? state.phase) as DelegationPhase,
    gateVersion: next.gateVersion, visits: next.visits, revisions: next.revisions,
    outcome,
  };
}

/* -------------------------------------- hold remediation ----------------------------------- */

export async function holdRemediateHitl(state: UnifiedDelegationState): Promise<Partial<UnifiedDelegationState>> {
  const resumed = interrupt<unknown, Record<string, unknown>>({
    kind: "hold_remediation",
    gateId: `${state.phase}-HOLD-REMEDIATE`,
    phase: state.phase,
    gateVersion: state.gateVersion,
    resealScope: resealScopeFor(state.note),
    summary: state.summary.slice(0, 1200),
  });
  const record = (resumed && typeof resumed === "object") ? resumed as Record<string, unknown> : {};
  return {
    decision: (String(record.decision) === "CANCEL" ? "CANCEL" : String(record.decision) === "HOLD" ? "HOLD" : "REVISE") as LifecycleGateDecision,
    note: typeof record.note === "string" ? record.note.slice(0, 500) : "",
    actorId: typeof record.actorId === "number" && Number.isSafeInteger(record.actorId) ? record.actorId : null,
    actorRole: typeof record.actorRole === "string" ? record.actorRole.slice(0, 80) : "",
    claimToken: typeof record.claimToken === "string" ? record.claimToken : null,
  };
}

export async function holdRemediatePersist(state: UnifiedDelegationState): Promise<Partial<UnifiedDelegationState>> {
  if (state.decision === "CANCEL") {
    await db.transaction(async (tx) => {
      await tx.update(s.projectDelegationRuns).set({
        lifecycleStatus: "cancelled", lifecyclePendingDecision: null, lifecyclePendingNote: null,
        lifecyclePendingReviewJson: null, lifecyclePendingActorId: null, lifecycleClaimToken: null,
        lifecycleClaimExpiresAt: null, lifecycleGateExpiresAt: null, updatedAt: new Date(),
      }).where(and(eq(s.projectDelegationRuns.id, state.runRowId), eq(s.projectDelegationRuns.lifecycleStatus, "held"), eq(s.projectDelegationRuns.lifecycleClaimToken, state.claimToken ?? "")));
      await recordApproval({
        gateId: `${state.phase}-HOLD-REMEDIATE`, threadId: state.threadId, approverId: state.actorId,
        approverRole: state.actorRole || "ceo-owner", decision: "CANCEL",
        artifactHashes: { artifact: state.artifactHash || sha(state.summary) }, justification: state.note || null,
      }, tx);
    });
    return { outcome: "cancelled" };
  }
  if (state.decision !== "REVISE" || state.visits >= 32) {
    return { outcome: "held" };
  }
  const now = new Date();
  await db.transaction(async (tx) => {
    const [updated] = await tx.update(s.projectDelegationRuns).set({
      lifecycleStatus: "awaiting_gate", lifecycleGateVersion: state.gateVersion + 1,
      lifecycleVisitCount: state.visits + 1, lifecycleRevisionCount: state.revisions + 1,
      lifecyclePendingDecision: null, lifecyclePendingNote: null, lifecyclePendingReviewJson: null, lifecyclePendingActorId: null,
      lifecycleGateExpiresAt: new Date(now.getTime() + GATE_TTL_MS),
      lifecycleClaimToken: null, lifecycleClaimExpiresAt: null, updatedAt: now,
    }).where(and(
      eq(s.projectDelegationRuns.id, state.runRowId),
      eq(s.projectDelegationRuns.lifecycleStatus, "held"),
      eq(s.projectDelegationRuns.lifecycleGateVersion, state.gateVersion),
      eq(s.projectDelegationRuns.lifecycleClaimToken, state.claimToken ?? ""),
    )).returning({ id: s.projectDelegationRuns.id });
    if (!updated) throw new Error("hold remediation CAS refused");
    await recordApproval({
      gateId: `${state.phase}-HOLD-REMEDIATE`, threadId: state.threadId, approverId: state.actorId,
      approverRole: state.actorRole || "ceo-owner", decision: "REVISE",
      artifactHashes: { artifact: state.artifactHash || sha(state.summary), resealScope: resealScopeFor(state.note) },
      justification: state.note || null,
    }, tx);
  });
  return { gateVersion: state.gateVersion + 1, visits: state.visits + 1, revisions: state.revisions + 1, outcome: "next" };
}

