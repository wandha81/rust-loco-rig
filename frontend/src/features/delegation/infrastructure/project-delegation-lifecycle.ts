/**
 * Project-delegation lifecycle (extracted from `project-delegation.ts`):
 * stale-claim reset, run claiming, unified-graph projection, auto-chain.
 */
import "server-only";
import { and, asc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { Annotation, Command, END, START, StateGraph, interrupt } from "@langchain/langgraph";
import { db } from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { logDelegationError, logDelegationWarning } from "./operational-log";
import { opaqueId } from "./project-delegation-plan";

export const CLAIM_LEASE_MS = 4 * 60_000;

export interface DelegationProcessResult {
  claimed: boolean;
  completed: boolean;
  runId?: string;
  interrupted?: boolean;
  code?: string;
}

/** Requeue runs whose worker claim expired mid-flight (crash or stale lease). */

export async function resetStaleDelegationClaims(): Promise<void> {
  const now = new Date();
  await db.update(s.projectDelegationRuns).set({
    status: "queued",
    claimToken: null,
    claimExpiresAt: null,
    updatedAt: now,
  }).where(and(eq(s.projectDelegationRuns.status, "running"), lte(s.projectDelegationRuns.claimExpiresAt, now)));
}

export async function claimDelegationRun(
  rowId: number,
): Promise<{ row: typeof s.projectDelegationRuns.$inferSelect; claimToken: string } | null> {
  const claimToken = opaqueId();
  const [row] = await db.update(s.projectDelegationRuns).set({
    status: "running",
    claimToken,
    claimExpiresAt: new Date(Date.now() + CLAIM_LEASE_MS),
    attempt: sql`${s.projectDelegationRuns.attempt} + 1`,
    updatedAt: new Date(),
  }).where(and(eq(s.projectDelegationRuns.id, rowId), eq(s.projectDelegationRuns.status, "queued"))).returning();
  return row ? { row, claimToken } : null;
}

/**
 * One-click Play run auto-chain: right after an approved kickoff, open the PH lifecycle
 * for projects wired to the unified graph (UNIFIED_DELEGATION_OTEL). The lifecycle start
 * runs the first phase's work to the Gate 1 HITL interrupt, so the single Play click
 * stops at Gate 1 instead of needing a second "start gates" click. Best effort by
 * design — a refusal keeps the manual `StartProjectLifecycleButton` path available.
 */

export async function projectRunsUnifiedGraph(projectId: number): Promise<boolean> {
  try {
    const { projectUsesUnifiedGraph } = await import("@/features/delegation/infrastructure/unified-runner");
    return await projectUsesUnifiedGraph(projectId);
  } catch {
    return false;
  }
}

export async function autoChainUnifiedLifecycle(run: { runId: string; projectId: number }): Promise<void> {
  try {
    if (!(await projectRunsUnifiedGraph(run.projectId))) return;
    const { startProjectDelegationLifecycle } = await import("@/features/delegation/infrastructure/lifecycle-runner");
    const started = await startProjectDelegationLifecycle(run.runId);
    if (!started.ok) logDelegationWarning("auto-chain lifecycle start refused", started.error);
  } catch (error) {
    logDelegationError("auto-chain lifecycle start failed", error);
  }
}

/** Run the checkpointed LangGraph for one claimed row, resolving the claim and attempt budget. */
