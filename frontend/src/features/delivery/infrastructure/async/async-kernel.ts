/**
 * Async task kernel (extracted from `tasks.ts`): tx plumbing, transitions,
 * lease/control reads, and binding validation shared by every task
 * lifecycle module. Lower layer — admission, settlement, and the task
 * lifecycle in `tasks.ts` all build on it.
 */
import "server-only";
import { and, asc, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { agentAsyncTasks as tasks, agentAsyncTaskEvents as events, agents, projectMembers, projects } from "@/platform/db/schema/index";
import type { db as database } from "@/platform/db/client";
import { withSqliteBusyRetry } from "@/platform/db/retry-sqlite";
import { withProcessWriteLock } from "@/platform/db/process-lock";
import { isRank, rankLevel } from "@/shared/rank";
import { sanitizeAsyncDetail, type AsyncErrorCode } from "./audit";

export type AsyncTx = Parameters<Parameters<typeof database.transaction>[0]>[0];

export type AsyncTaskRow = typeof tasks.$inferSelect;

export type Tx = AsyncTx;

export type Row = AsyncTaskRow;

export const ASYNC_DEADLINE_DEFAULT_MS = 15 * 60_000;

export const ASYNC_DEADLINE_MIN_MS = 60_000;

export const ASYNC_DEADLINE_MAX_MS = 60 * 60_000;

export const ASYNC_MAX_ATTEMPTS_DEFAULT = 3;

export const CONTROL_ID = "__sdlc_async_pause_control__";

export const ASYNC_TERMINAL_STATUSES = ["succeeded", "failed", "cancelled", "timed_out", "dead_letter"] as const;

export const TERMINAL: readonly string[] = ASYNC_TERMINAL_STATUSES;

export const BATCH_SIZE = 32;

export const LEASE_MS = 30_000;

export const BUSY_RETRIES = 10;

// Database clock, not an individual runner's wall clock, governs leases and deadlines.

export async function now(tx: Tx): Promise<number> {
  const row = await tx.get<{ value: number }>(sql`select cast((julianday('now') - 2440587.5) * 86400000 as integer) as value`);
  if (!row || !Number.isSafeInteger(row.value)) throw new Error("async database clock unavailable");
  return row.value;
}

/** Change a task using its version as a CAS; event and row commit or roll back together. */

export async function transition(tx: Tx, row: Row, patch: Partial<typeof tasks.$inferInsert>, event: string, at: number, detail = ""): Promise<boolean> {
  const changed = await tx.update(tasks).set({ ...patch, version: row.version + 1, updatedAt: at })
    .where(and(eq(tasks.id, row.id), eq(tasks.version, row.version), eq(tasks.status, row.status)))
    .returning({ id: tasks.id });
  if (!changed.length) return false;
  await tx.insert(events).values({ taskId: row.id, sequence: row.version + 1, event: `sdlc.async.${event}`, detail: sanitizeAsyncDetail(detail), createdAt: at });
  return true;
}

export async function readAsyncNow(tx: Tx): Promise<number> { return now(tx); }

export async function transitionAsyncTask(tx: Tx, row: Row, patch: Partial<typeof tasks.$inferInsert>, event: string, at: number, detail = ""): Promise<boolean> {
  return transition(tx, row, patch, event, at, detail);
}

export async function runInAsyncTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> { return withTx(fn); }

export async function getTask(tx: Tx, id: string): Promise<Row | undefined> {
  const [row] = await tx.select().from(tasks).where(eq(tasks.id, id)).limit(1);
  return row;
}

export function validId(id: string): boolean {
  return typeof id === "string" && id.length > 0 && id.length <= 160 && id !== CONTROL_ID && !/[\x00-\x1f]/.test(id);
}

export async function withTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const { db } = await import("@/platform/db/client");
  return withSqliteBusyRetry(() => withProcessWriteLock(() => db.transaction(fn, { behavior: "immediate" })));
}

/** A control row must exist and say resumed: missing or corrupt control fails closed. */

export async function isResumed(tx: Tx): Promise<boolean> {
  const control = await getTask(tx, CONTROL_ID);
  return control?.kind === "control" && control.status === "resumed";
}

/** Shared transaction-safe check for bounded server-only task consumers. */

export async function asyncControlIsResumed(tx: AsyncTx): Promise<boolean> {
  return isResumed(tx);
}

// Revalidate both stored identities within the admission or claim transaction. An unset or forged
// binding is refused; the inactive seam has no public API that accepts parent bindings.

export async function validBindings(tx: Tx, row: Pick<Row, "projectId" | "parentAgentId" | "childAgentId"> & { kind?: string }): Promise<boolean> {
  if (!row.projectId || !row.parentAgentId || !row.childAgentId
    || (row.parentAgentId === row.childAgentId && row.kind !== "deepagent_parent")) return false;
  const members = await tx.select({ id: agents.id, rank: agents.rank }).from(agents)
    .innerJoin(projectMembers, eq(projectMembers.agentId, agents.id))
    .innerJoin(projects, eq(projects.id, projectMembers.projectId))
    .where(and(eq(projects.id, row.projectId), isNull(projects.archivedAt), eq(agents.isRetired, false), inArray(agents.id, [...new Set([row.parentAgentId, row.childAgentId])])));
  const parent = members.find((member) => member.id === row.parentAgentId);
  const child = members.find((member) => member.id === row.childAgentId);
  return !!parent && !!child && isRank(parent.rank) && isRank(child.rank)
    && (row.parentAgentId === row.childAgentId || rankLevel(parent.rank) <= rankLevel(child.rank));
}

export function isRetryableSqliteError(error: unknown): boolean {
  const code = typeof error === "object" && error !== null ? (error as { code?: string; cause?: { code?: string } }).code ?? (error as { cause?: { code?: string } }).cause?.code : undefined;
  if (code === "SQLITE_BUSY" || code === "SQLITE_LOCKED" || code === "SQLITE_CONSTRAINT_UNIQUE" || code === "SQLITE_CONSTRAINT") return true;
  const msg = error instanceof Error ? error.message : String(error);
  return /SQLITE_BUSY|database is locked|UNIQUE constraint failed/i.test(msg);
}

export function positiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/** Internal server-only admission seam (no HTTP route, no model tool, never runs a task).
 * Resolves authorization and idempotency server-side inside BEGIN IMMEDIATE. */
