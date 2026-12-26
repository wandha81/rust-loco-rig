import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, isNull, lte, or } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { isDeliveryMode, type DelegationPhase } from "../domain/lifecycle";
import type { LifecycleGateDecision } from "../domain/lifecycle";
import type { PhaseGateReview } from "../domain/phase-policy";
import { claimLifecycleGateDecision } from "./lifecycle-claim";
import { invokeUnifiedGraph, unifiedThreadStarted } from "./unified-graph";
import { isOpsPhase } from "../domain/unified-delegation";
import { logDelegationError } from "./operational-log";
import { unifiedDelegationGraphEnabled } from "@/platform/config/observability";
import { UNIFIED_DELEGATION_OTEL } from "@/features/workflows";

const GATE_LEASE_MS = 4 * 60_000;
const MAX_NOTE = 500;

type RunRow = typeof s.projectDelegationRuns.$inferSelect;

/**
 * Whether this project's lifecycle runs on the unified StateGraph: the deployment-wide
 * flag enables it everywhere; otherwise a project that explicitly selected the Unified
 * v1.3 template at creation opts in per-project. The legacy runner runs the rest.
 */
export async function projectUsesUnifiedGraph(projectId: number): Promise<boolean> {
  if (unifiedDelegationGraphEnabled()) return true;
  const [project] = await db.select({ delegationWorkflowId: s.projects.delegationWorkflowId })
    .from(s.projects).where(eq(s.projects.id, projectId)).limit(1);
  if (!project?.delegationWorkflowId) return false;
  const [workflow] = await db.select({ slug: s.workflowDefinitions.slug })
    .from(s.workflowDefinitions).where(eq(s.workflowDefinitions.id, project.delegationWorkflowId)).limit(1);
  return workflow?.slug === UNIFIED_DELEGATION_OTEL.slug;
}

function modeFor(row: RunRow) {
  return isDeliveryMode(row.deliveryMode) ? row.deliveryMode : "NEW" as const;
}
function routeFor(row: RunRow): DelegationPhase[] {
  try {
    const parsed = JSON.parse(row.lifecycleRouteJson) as DelegationPhase[];
    return Array.isArray(parsed) && parsed.length ? parsed : [row.lifecyclePhase ?? "PH01"];
  } catch { return [row.lifecyclePhase ?? "PH01"]; }
}
function countersFor(row: RunRow): Record<string, number> {
  try { return JSON.parse(row.breakerCountersJson) as Record<string, number>; } catch { return {}; }
}
function sealsFor(row: RunRow): Record<string, string> {
  try { return JSON.parse(row.sealHashesJson) as Record<string, string>; } catch { return {}; }
}
export function deliveryThreadId(threadId: string): string { return `${threadId}:unified`; }
export function opsThreadId(threadId: string): string { return `${threadId}:ops`; }

function initialState(row: RunRow, workflow: "delivery" | "ops") {
  return {
    runRowId: row.id, mode: modeFor(row), workflow, route: routeFor(row),
    phase: (row.lifecyclePhase ?? "PH01") as DelegationPhase,
    gateVersion: row.lifecycleGateVersion, visits: row.lifecycleVisitCount, revisions: row.lifecycleRevisionCount,
    counters: countersFor(row), seals: sealsFor(row),
    testSuiteSha256: row.testSuiteSha256, sealStatus: row.sealStatus,
  };
}

async function clearClaim(runRowId: number, token: string): Promise<void> {
  await db.update(s.projectDelegationRuns)
    .set({ lifecycleClaimToken: null, lifecycleClaimExpiresAt: null, updatedAt: new Date() })
    .where(and(eq(s.projectDelegationRuns.id, runRowId), eq(s.projectDelegationRuns.lifecycleClaimToken, token)));
}

/** After a delivery-graph approval lands on PH06, immediately start the ops graph (W2 handoff). */
async function maybeStartOpsGraph(row: RunRow): Promise<void> {
  const [fresh] = await db.select().from(s.projectDelegationRuns).where(eq(s.projectDelegationRuns.id, row.id)).limit(1);
  if (!fresh || fresh.lifecycleStatus !== "awaiting_gate" || !fresh.lifecyclePhase || !isOpsPhase(fresh.lifecyclePhase)) return;
  const threadId = opsThreadId(fresh.threadId);
  if (await unifiedThreadStarted(threadId)) return;
  await invokeUnifiedGraph({
    workflow: "ops", threadId, runId: fresh.runId, projectId: fresh.projectId,
    initial: initialState(fresh, "ops"),
  });
}

/** Start the delivery graph for a just-started lifecycle (phase already CAS-written by the runner). */
export async function startUnifiedGraph(runId: string): Promise<void> {
  const [row] = await db.select().from(s.projectDelegationRuns).where(eq(s.projectDelegationRuns.runId, runId)).limit(1);
  if (!row) return;
  await invokeUnifiedGraph({
    workflow: "delivery", threadId: deliveryThreadId(row.threadId), runId: row.runId, projectId: row.projectId,
    initial: initialState(row, "delivery"),
  });
}

/**
 * Graph-backed gate decision. Called by the lifecycle runner AFTER its shared
 * validations (expiry, reviewer, phase/version, review contract, transition
 * pre-check) and BEFORE the legacy CAS transition — the graph's persist node performs
 * the same CAS (now also writing T0b counters/seals + ApprovalLedger atomically).
 */
export async function decideUnifiedGate(input: {
  run: RunRow;
  reviewer: { id: number; name: string };
  phase: DelegationPhase;
  gateVersion: number;
  decision: LifecycleGateDecision;
  note: string;
  review: PhaseGateReview | null;
}): Promise<{ ok: true; interrupted: boolean } | { ok: false; error: string }> {
  const { run, reviewer } = input;
  const token = await claimLifecycleGateDecision({
    runId: run.id, phase: input.phase, version: input.gateVersion, decision: input.decision,
    note: input.note.slice(0, MAX_NOTE), actorId: reviewer.id,
    reviewJson: input.review ? JSON.stringify(input.review) : null,
    now: new Date(), leaseMs: GATE_LEASE_MS,
  });
  if (!token) return { ok: false, error: "A lifecycle decision is already being recorded." };
  const workflow = isOpsPhase(input.phase) ? "ops" : "delivery";
  const threadId = workflow === "ops" ? opsThreadId(run.threadId) : deliveryThreadId(run.threadId);
  try {
    if (!(await unifiedThreadStarted(threadId))) {
      // No checkpoint yet (graph start failed earlier, or ops handoff not yet invoked):
      // run the phase work first; the human re-clicks to record the decision.
      await invokeUnifiedGraph({
        workflow, threadId, runId: run.runId, projectId: run.projectId, initial: initialState(run, workflow),
      });
      await clearClaim(run.id, token);
      return { ok: true, interrupted: true };
    }
    await invokeUnifiedGraph({
      workflow, threadId, runId: run.runId, projectId: run.projectId,
      resume: {
        decision: input.decision, note: input.note.slice(0, MAX_NOTE),
        actorId: reviewer.id, actorRole: reviewer.name, claimToken: token,
        acknowledgedCriteria: input.review?.acknowledgedCriteria ?? [],
        evidenceReferences: input.review?.evidenceReferences ?? [],
      },
    });
    if (workflow === "delivery") await maybeStartOpsGraph(run).catch((e) => logDelegationError("ops handoff failed", e));
    const [fresh] = await db.select({ lifecycleStatus: s.projectDelegationRuns.lifecycleStatus })
      .from(s.projectDelegationRuns).where(eq(s.projectDelegationRuns.id, run.id)).limit(1);
    return { ok: true, interrupted: fresh?.lifecycleStatus === "awaiting_gate" };
  } catch (error) {
    await clearClaim(run.id, token).catch(() => {});
    logDelegationError("decideUnifiedGate failed", error);
    return { ok: false, error: "The lifecycle decision could not be recorded. Retry the same decision." };
  }
}

/** Claim for hold remediation (status = held; same pending/claim columns, same lease rules). */
async function claimHoldDecision(input: {
  runId: number; phase: DelegationPhase; version: number; decision: "REVISE" | "CANCEL" | "HOLD";
  note: string; actorId: number;
}): Promise<string | null> {
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const [claimed] = await db.update(s.projectDelegationRuns).set({
    lifecyclePendingDecision: input.decision, lifecyclePendingNote: input.note,
    lifecyclePendingActorId: input.actorId, lifecycleClaimToken: token,
    lifecycleClaimExpiresAt: new Date(now.getTime() + GATE_LEASE_MS), updatedAt: now,
  }).where(and(
    eq(s.projectDelegationRuns.id, input.runId),
    eq(s.projectDelegationRuns.lifecycleStatus, "held"),
    eq(s.projectDelegationRuns.lifecyclePhase, input.phase),
    eq(s.projectDelegationRuns.lifecycleGateVersion, input.version),
    or(isNull(s.projectDelegationRuns.lifecyclePendingDecision), and(
      eq(s.projectDelegationRuns.lifecyclePendingDecision, input.decision),
      eq(s.projectDelegationRuns.lifecyclePendingNote, input.note),
      eq(s.projectDelegationRuns.lifecyclePendingActorId, input.actorId),
    )),
    or(isNull(s.projectDelegationRuns.lifecycleClaimToken), lte(s.projectDelegationRuns.lifecycleClaimExpiresAt, now)),
  )).returning({ id: s.projectDelegationRuns.id });
  return claimed ? token : null;
}

/**
 * HoldRemediate resume (mermaid HoldRisk loop): REVISE re-opens the same phase gate
 * (re-seal scope derived in-graph), CANCEL closes cancelled, HOLD stays held and the
 * graph re-interrupts at the remediation gate.
 */
export async function decideUnifiedHold(input: {
  runId: string; phase: DelegationPhase; gateVersion: number;
  decision: LifecycleGateDecision; note?: string; actorId: number;
}): Promise<{ ok: true; interrupted: boolean } | { ok: false; error: string }> {
  const [run] = await db.select().from(s.projectDelegationRuns).where(eq(s.projectDelegationRuns.runId, input.runId)).limit(1);
  if (!run || run.lifecycleStatus !== "held") return { ok: false, error: "This lifecycle is not on hold." };
  if (!(await projectUsesUnifiedGraph(run.projectId))) return { ok: false, error: "Unified graph is disabled; held remediation is unavailable." };
  if (input.phase !== run.lifecyclePhase || input.gateVersion !== run.lifecycleGateVersion) {
    return { ok: false, error: "This hold decision is stale. Refresh and retry." };
  }
  if (input.decision !== "REVISE" && input.decision !== "CANCEL" && input.decision !== "HOLD") {
    return { ok: false, error: "While held, choose Request revision (remediate & re-seal), Hold, or Cancel." };
  }
  const [reviewer] = await db.select({ id: s.agents.id, name: s.agents.name }).from(s.agents)
    .where(and(eq(s.agents.id, input.actorId), eq(s.agents.rank, "ceo"), eq(s.agents.isOwner, true), eq(s.agents.isRetired, false))).limit(1);
  if (!reviewer) return { ok: false, error: "The authenticated reviewer is no longer authorized." };
  const note = typeof input.note === "string" ? input.note.trim().slice(0, MAX_NOTE) : "";
  const token = await claimHoldDecision({
    runId: run.id, phase: input.phase, version: input.gateVersion,
    decision: input.decision, note, actorId: reviewer.id,
  });
  if (!token) return { ok: false, error: "A hold decision is already being recorded." };
  const workflow = run.lifecyclePhase && isOpsPhase(run.lifecyclePhase) ? "ops" : "delivery";
  const threadId = workflow === "ops" ? opsThreadId(run.threadId) : deliveryThreadId(run.threadId);
  try {
    await invokeUnifiedGraph({
      workflow, threadId, runId: run.runId, projectId: run.projectId,
      resume: { decision: input.decision, note, actorId: reviewer.id, actorRole: reviewer.name, claimToken: token },
    });
    const [fresh] = await db.select({ lifecycleStatus: s.projectDelegationRuns.lifecycleStatus })
      .from(s.projectDelegationRuns).where(eq(s.projectDelegationRuns.id, run.id)).limit(1);
    return { ok: true, interrupted: fresh?.lifecycleStatus === "awaiting_gate" || fresh?.lifecycleStatus === "held" };
  } catch (error) {
    await clearClaim(run.id, token).catch(() => {});
    logDelegationError("decideUnifiedHold failed", error);
    return { ok: false, error: "The hold decision could not be recorded. Retry the same decision." };
  }
}
