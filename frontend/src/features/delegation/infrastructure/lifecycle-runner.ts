import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { isDeliveryMode, validateLifecycleRoute, type DeliveryMode, type DelegationPhase } from "../domain/lifecycle";
import { transitionLifecycleGate, type LifecycleGateDecision, type LifecycleProgress } from "../domain/lifecycle";
import { PHASE_GATE_POLICY_VERSION, validatePhaseGateReview, type PhaseGateReview } from "../domain/phase-policy";
import { claimLifecycleGateDecision } from "./lifecycle-claim";
import { logDelegationError } from "./operational-log";
import { projectDelegationEnabled } from "@/platform/config/delegation";

const GATE_LEASE_MS = 4 * 60_000;
const GATE_TTL_MS = 7 * 24 * 60 * 60_000;
const MAX_NOTE = 500;

type LifecycleRunRow = typeof s.projectDelegationRuns.$inferSelect;
function modeFor(row: LifecycleRunRow): DeliveryMode {
  return isDeliveryMode(row.deliveryMode) ? row.deliveryMode : "NEW";
}
function routeFor(row: LifecycleRunRow): DelegationPhase[] {
  let route: unknown;
  try { route = JSON.parse(row.lifecycleRouteJson); } catch { route = null; }
  if (!validateLifecycleRoute(route, modeFor(row))) throw new Error("The saved lifecycle route is invalid.");
  return route;
}
function progressFor(row: LifecycleRunRow, route: DelegationPhase[]): LifecycleProgress {
  return { status: row.lifecycleStatus, route, phase: row.lifecyclePhase,
    gateVersion: row.lifecycleGateVersion, visits: row.lifecycleVisitCount, revisions: row.lifecycleRevisionCount };
}

/**
 * The lifecycle row is its durable checkpoint and source of truth. There is deliberately no
 * separate LangGraph checkpoint: two independently committed stores could disagree after a crash.
 * Every transition is a SQLite CAS; the decision and its activity audit record commit together.
 */
export async function startProjectDelegationLifecycle(runId: string): Promise<{ ok: true; interrupted: true } | { ok: false; error: string }> {
  if (!projectDelegationEnabled()) return { ok: false, error: "Project delegation is disabled." };
  const [run] = await db.select().from(s.projectDelegationRuns).where(eq(s.projectDelegationRuns.runId, runId)).limit(1);
  if (!run || run.status !== "approved") return { ok: false, error: "Only an approved kickoff can start PH lifecycle gates." };
  const [project] = await db.select({ id: s.projects.id }).from(s.projects)
    .where(and(eq(s.projects.id, run.projectId), isNull(s.projects.archivedAt))).limit(1);
  if (!project) return { ok: false, error: "The project is no longer available for lifecycle review." };
  if (run.lifecycleStatus !== "not_started") return { ok: false, error: "The lifecycle has already started or reached a terminal state." };
  let route: DelegationPhase[];
  try { route = routeFor(run); } catch { return { ok: false, error: "The saved lifecycle route is invalid." }; }
  const first = route[0];
  if (!first) return { ok: false, error: "The lifecycle route is empty." };
  const now = new Date();
  const [started] = await db.update(s.projectDelegationRuns).set({
    lifecycleStatus: "awaiting_gate", lifecyclePhase: first, lifecycleGateVersion: 1,
    lifecycleVisitCount: 1, lifecycleRevisionCount: 0,
    lifecycleGateExpiresAt: new Date(now.getTime() + GATE_TTL_MS), updatedAt: now,
  }).where(and(eq(s.projectDelegationRuns.id, run.id), eq(s.projectDelegationRuns.status, "approved"),
    eq(s.projectDelegationRuns.lifecycleStatus, "not_started"))).returning({ id: s.projectDelegationRuns.id });
  if (!started) return { ok: false, error: "The lifecycle has already started or changed." };
  const { startUnifiedGraph, projectUsesUnifiedGraph } = await import("./unified-runner");
  if (await projectUsesUnifiedGraph(project.id)) {
    // Run the first phase's work to its HITL interrupt. A graph failure leaves the
    // gate awaiting in the DB; the decide path re-invokes initial work as a fallback.
    await startUnifiedGraph(runId).catch(async (error) => {
      logDelegationError("startUnifiedGraph failed", error);
      // One delayed retry: the first attempt runs right after the kickoff approval's
      // write burst in the same Play request and can transiently hit SQLITE_BUSY.
      await new Promise((resolve) => { setTimeout(resolve, 750); });
      await startUnifiedGraph(runId).catch((retry) => logDelegationError("startUnifiedGraph retry failed", retry));
    });
  }
  return { ok: true, interrupted: true };
}

export async function decideProjectDelegationLifecycleGate(input: {
  runId: string; phase: DelegationPhase; gateVersion: number; decision: LifecycleGateDecision; note?: string; actorId: number;
  review?: Pick<PhaseGateReview, "acknowledgedCriteria" | "evidenceReferences">;
}): Promise<{ ok: true; interrupted: boolean } | { ok: false; error: string }> {
  if (!projectDelegationEnabled()) return { ok: false, error: "Project delegation is disabled." };
  const [run] = await db.select().from(s.projectDelegationRuns).where(eq(s.projectDelegationRuns.runId, input.runId)).limit(1);
  if (!run) return { ok: false, error: "This lifecycle gate is no longer awaiting a decision." };
  if (run.lifecycleStatus === "held") {
    const { decideUnifiedHold, projectUsesUnifiedGraph } = await import("./unified-runner");
    if (await projectUsesUnifiedGraph(run.projectId)) return decideUnifiedHold(input);
  }
  if (run.lifecycleStatus !== "awaiting_gate") return { ok: false, error: "This lifecycle gate is no longer awaiting a decision." };
  const [project] = await db.select({ id: s.projects.id }).from(s.projects)
    .where(and(eq(s.projects.id, run.projectId), isNull(s.projects.archivedAt))).limit(1);
  if (!project) return { ok: false, error: "The project is no longer available for lifecycle review." };
  const [reviewer] = await db.select({ id: s.agents.id, name: s.agents.name }).from(s.agents)
    .where(and(eq(s.agents.id, input.actorId), eq(s.agents.rank, "ceo"), eq(s.agents.isOwner, true), eq(s.agents.isRetired, false))).limit(1);
  if (!reviewer) return { ok: false, error: "The authenticated reviewer is no longer authorized." };
  const now = new Date();
  if (run.lifecycleGateExpiresAt && run.lifecycleGateExpiresAt.getTime() <= now.getTime()) {
    // Expiry is a transition like any other: the hold and its audit record commit
    // in one transaction, so an expired gate can never be held without a trail
    // naming the reviewer who observed the expiry and the policy version.
    try {
      const held = await db.transaction(async (tx) => {
        const [updated] = await tx.update(s.projectDelegationRuns).set({ lifecycleStatus: "held", lifecyclePendingDecision: null,
          lifecyclePendingNote: null, lifecyclePendingReviewJson: null, lifecyclePendingActorId: null, lifecycleClaimToken: null,
          lifecycleClaimExpiresAt: null, lifecycleGateExpiresAt: null, updatedAt: now })
          .where(and(eq(s.projectDelegationRuns.id, run.id), eq(s.projectDelegationRuns.lifecycleStatus, "awaiting_gate"),
            eq(s.projectDelegationRuns.lifecycleGateVersion, run.lifecycleGateVersion)))
          .returning({ id: s.projectDelegationRuns.id });
        if (!updated) return null;
        await tx.insert(s.projectActivity).values({ projectId: run.projectId, actorId: input.actorId,
          actorName: reviewer.name, action: "lifecycle_expired",
          detail: JSON.stringify({ phase: run.lifecyclePhase, decision: "EXPIRED", note: null,
            review: null, reason: "gate_expired", expiredAt: now.toISOString(),
            reviewPolicy: `${PHASE_GATE_POLICY_VERSION}-human-attestation-not-automated-evidence` }) });
        return updated;
      });
      if (!held) return { ok: false, error: "This lifecycle gate is no longer awaiting a decision." };
    } catch (error) {
      logDelegationError("expireProjectDelegationLifecycleGate failed", error);
      return { ok: false, error: "The expired lifecycle gate could not be placed on hold. Retry." };
    }
    return { ok: false, error: "The lifecycle gate expired and was placed on hold." };
  }
  if (input.phase !== run.lifecyclePhase || input.gateVersion !== run.lifecycleGateVersion) {
    return { ok: false, error: "This lifecycle decision is stale. Refresh the gate and review the current phase." };
  }
  let route: DelegationPhase[];
  try { route = routeFor(run); } catch { return { ok: false, error: "The saved lifecycle route is invalid." }; }
  const reviewResult = input.review === undefined && input.decision !== "APPROVE"
    ? null : validatePhaseGateReview(input.phase, input.review);
  if (input.decision === "APPROVE" && (!reviewResult || !reviewResult.ok)) {
    return { ok: false, error: "Approval requires every phase review criterion and at least one bounded evidence reference." };
  }
  if (input.review !== undefined && (!reviewResult || !reviewResult.ok)) {
    return { ok: false, error: "The phase review checklist or evidence references are invalid or incomplete." };
  }
  const review = reviewResult?.ok ? reviewResult.review : null;
  const reviewJson = review ? JSON.stringify(review) : null;
  const transition = transitionLifecycleGate({ mode: modeFor(run), current: progressFor(run, route),
    expectedPhase: input.phase, expectedVersion: input.gateVersion, decision: input.decision,
    evidenceReviewed: Boolean(review) });
  if (!transition.ok) return { ok: false, error: `Lifecycle decision refused: ${transition.reason}.` };
  const note = typeof input.note === "string" ? input.note.trim().slice(0, MAX_NOTE) : "";
  const { decideUnifiedGate, projectUsesUnifiedGraph } = await import("./unified-runner");
  if (await projectUsesUnifiedGraph(run.projectId)) {
    // Unified StateGraph path: validations above are shared; the graph persist node
    // performs the CAS transition + T0b counters/seals + ApprovalLedger atomically.
    return decideUnifiedGate({ run, reviewer, phase: input.phase, gateVersion: input.gateVersion, decision: input.decision, note, review });
  }
  const token = await claimLifecycleGateDecision({ runId: run.id, phase: input.phase, version: input.gateVersion,
    decision: input.decision, note, actorId: input.actorId, reviewJson, now, leaseMs: GATE_LEASE_MS });
  if (!token) return { ok: false, error: "A lifecycle decision is already being recorded." };
  const next = transition.progress;
  try {
    const result = await db.transaction(async (tx) => {
      const [updated] = await tx.update(s.projectDelegationRuns).set({
        lifecycleStatus: next.status, lifecyclePhase: next.phase, lifecycleGateVersion: next.gateVersion,
        lifecycleVisitCount: next.visits, lifecycleRevisionCount: next.revisions,
        lifecyclePendingDecision: null, lifecyclePendingNote: null, lifecyclePendingReviewJson: null, lifecyclePendingActorId: null,
        lifecycleGateExpiresAt: next.status === "awaiting_gate" ? new Date(now.getTime() + GATE_TTL_MS) : null,
        lifecycleClaimToken: null, lifecycleClaimExpiresAt: null, updatedAt: now,
      }).where(and(eq(s.projectDelegationRuns.id, run.id), eq(s.projectDelegationRuns.lifecycleStatus, "awaiting_gate"),
        eq(s.projectDelegationRuns.lifecyclePhase, input.phase), eq(s.projectDelegationRuns.lifecycleGateVersion, input.gateVersion),
        eq(s.projectDelegationRuns.lifecyclePendingDecision, input.decision), eq(s.projectDelegationRuns.lifecycleClaimToken, token)))
        .returning({ id: s.projectDelegationRuns.id });
      if (!updated) throw new Error("The lifecycle gate changed before the decision was recorded.");
      await tx.insert(s.projectActivity).values({ projectId: run.projectId, actorId: input.actorId,
        actorName: reviewer.name, action: `lifecycle_${input.decision.toLowerCase()}`,
        detail: JSON.stringify({ phase: input.phase, decision: input.decision, note: note || null,
          review: review ?? null, reviewPolicy: `${PHASE_GATE_POLICY_VERSION}-human-attestation-not-automated-evidence` }) });
      return updated;
    });
    return result ? { ok: true, interrupted: next.status === "awaiting_gate" } : { ok: false, error: "The lifecycle decision was not recorded." };
  } catch (error) {
    // Preserve the pending decision after a failure. The lease can expire and that same decision
    // can be safely reclaimed; a different decision cannot overwrite it.
    logDelegationError("decideProjectDelegationLifecycleGate failed", error);
    return { ok: false, error: "The lifecycle decision could not be recorded. Retry the same decision." };
  }
}
