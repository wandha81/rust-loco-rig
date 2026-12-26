import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, inArray, lte, or } from "drizzle-orm";
import { isRank, rankLevel } from "@/shared/rank";;
import { asyncTasksEnabled } from "./flags";

import { BATCH_SIZE, BUSY_RETRIES, CONTROL_ID, LEASE_MS, TERMINAL, getTask, isResumed, isRetryableSqliteError, now, positiveInt, transition, validBindings, validId, withTx } from "./async-kernel";
import { agentAsyncTasks as tasks, agentAsyncTaskEvents as events } from "@/platform/db/schema/index";
export type { AsyncTaskRow, AsyncTx } from "./async-kernel";
export { ASYNC_DEADLINE_DEFAULT_MS, ASYNC_DEADLINE_MAX_MS, ASYNC_DEADLINE_MIN_MS, ASYNC_MAX_ATTEMPTS_DEFAULT, ASYNC_TERMINAL_STATUSES, asyncControlIsResumed, readAsyncNow, runInAsyncTx, transitionAsyncTask } from "./async-kernel";
import type { AsyncTaskRow } from "./async-kernel";
export type { AsyncAdmissionInput, AsyncAdmissionResult, DurableGraphAdmissionInput, DurableGraphChildAdmission } from "./async-admission";
export { admitDurableGraphRun, admitTask } from "./async-admission";
export { claimDurableChildTask, completeDurableChildTask, failDurableChildTask, settleUnusedDurableChildTasks } from "./async-child-settlement";

export async function claimTask(id: string, options?: { leaseMs?: number; nowMs?: number }): Promise<{ ok: true; token: string; attempt: number } | { ok: false; code: string }> {
  if (!asyncTasksEnabled()) return { ok: false, code: "disabled" };
  if (!validId(id) || (options?.leaseMs !== undefined && (!Number.isSafeInteger(options.leaseMs) || options.leaseMs < 1 || options.leaseMs > 240_000))) return { ok: false, code: "validation" };
  for (let retry = 0; retry <= BUSY_RETRIES; retry++) {
    try {
      return await withTx(async (tx) => {
        if (!await isResumed(tx)) return { ok: false as const, code: "paused" };
        const row = await getTask(tx, id);
        if (!row || !["task", "deepagent_parent"].includes(row.kind) || row.status !== "queued") return { ok: false as const, code: "not_claimable" };
        if (!await validBindings(tx, row)) return { ok: false as const, code: "not_authorized" };
        const at = positiveInt(options?.nowMs) ? options.nowMs : await now(tx);
        if (row.deadlineAt <= at) return { ok: false as const, code: "deadline" };
        if (row.attempt >= row.maxAttempts) return { ok: false as const, code: "exhausted" };
        const token = randomUUID();
        const leaseMs = options?.leaseMs ?? LEASE_MS;
        const won = await transition(tx, row, { status: "running", attempt: row.attempt + 1, claimToken: token, claimExpiresAt: Math.min(row.deadlineAt, at + leaseMs) }, "claimed", at);
        return won ? { ok: true as const, token, attempt: row.attempt + 1 } : { ok: false as const, code: "conflict" };
      });
    } catch (error) {
      if (!isRetryableSqliteError(error) || retry === BUSY_RETRIES) throw error;
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }
  return { ok: false, code: "busy" };
}

/** Atomically claims the oldest eligible queued task with an exclusive bounded lease. */
export async function claimNextQueuedTask(options?: {
  leaseMs?: number;
  kinds?: readonly string[];
  nowMs?: number;
}): Promise<{ ok: true; task: AsyncTaskRow; token: string; attempt: number } | { ok: false; code: string }> {
  if (!asyncTasksEnabled()) return { ok: false, code: "disabled" };
  if (options?.leaseMs !== undefined && (!Number.isSafeInteger(options.leaseMs) || options.leaseMs < 1 || options.leaseMs > 240_000)) {
    return { ok: false, code: "validation" };
  }
  const allowedKinds = options?.kinds?.length ? [...options.kinds] : ["task", "deepagent_parent"];
  for (let retry = 0; retry <= BUSY_RETRIES; retry++) {
    try {
      return await withTx(async (tx) => {
        if (!await isResumed(tx)) return { ok: false as const, code: "paused" };
        const at = positiveInt(options?.nowMs) ? options.nowMs : await now(tx);
        const candidates = await tx
          .select()
          .from(tasks)
          .where(and(inArray(tasks.kind, allowedKinds), eq(tasks.status, "queued"), gt(tasks.deadlineAt, at)))
          .orderBy(asc(tasks.createdAt), asc(tasks.id))
          .limit(BATCH_SIZE);

        for (const row of candidates) {
          if (row.attempt >= row.maxAttempts) continue;
          if (!await validBindings(tx, row)) continue;
          const token = randomUUID();
          const leaseMs = options?.leaseMs ?? LEASE_MS;
          const claimExpiresAt = Math.min(row.deadlineAt, at + leaseMs);
          const won = await transition(
            tx,
            row,
            { status: "running", attempt: row.attempt + 1, claimToken: token, claimExpiresAt },
            "claimed",
            at,
          );
          if (won) {
            const refreshed = await getTask(tx, row.id);
            if (refreshed) return { ok: true as const, task: refreshed, token, attempt: row.attempt + 1 };
          }
        }
        return { ok: false as const, code: "not_claimable" };
      });
    } catch (error) {
      if (!isRetryableSqliteError(error) || retry === BUSY_RETRIES) throw error;
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }
  return { ok: false, code: "busy" };
}

/**
 * Persists a bounded worker progress checkpoint fenced by the active claim token and attempt.
 * Rejects expired, cancelled, paused, or superseded workers without modifying task state.
 */
export async function saveTaskCheckpoint(
  id: string,
  token: string,
  attempt: number,
  checkpointJson: string,
  options?: { extendLeaseMs?: number; nowMs?: number },
): Promise<{ ok: true; checkpointSeq: number; claimExpiresAt: number } | { ok: false; code: string }> {
  if (!asyncTasksEnabled()) return { ok: false, code: "disabled" };
  if (
    !validId(id)
    || typeof token !== "string"
    || token.length === 0
    || token.length > 64
    || !Number.isSafeInteger(attempt)
    || attempt < 1
    || typeof checkpointJson !== "string"
    || Buffer.byteLength(checkpointJson) > 16_384
    || (options?.extendLeaseMs !== undefined && (!Number.isSafeInteger(options.extendLeaseMs) || options.extendLeaseMs < 1 || options.extendLeaseMs > 240_000))
  ) {
    return { ok: false, code: "validation" };
  }
  return withTx(async (tx) => {
    const row = await getTask(tx, id);
    if (!row || !["task", "deepagent_parent"].includes(row.kind)) return { ok: false as const, code: "not_found" };
    const at = positiveInt(options?.nowMs) ? options.nowMs : await now(tx);
    if (!await isResumed(tx)) return { ok: false as const, code: "paused" };
    if (row.status === "cancel_requested" || row.status === "cancelled") return { ok: false as const, code: "cancelled" };
    if (row.deadlineAt <= at) return { ok: false as const, code: "deadline" };
    if (row.status !== "running" || row.attempt !== attempt || row.claimToken !== token || row.claimExpiresAt === null || row.claimExpiresAt <= at) {
      return { ok: false as const, code: "stale" };
    }
    const nextSeq = row.checkpointSeq + 1;
    const nextExpiry = options?.extendLeaseMs !== undefined
      ? Math.min(row.deadlineAt, at + options.extendLeaseMs)
      : row.claimExpiresAt;
    const won = await transition(
      tx,
      row,
      { checkpointJson, checkpointSeq: nextSeq, claimExpiresAt: nextExpiry },
      "checkpointed",
      at,
      `seq=${nextSeq}`,
    );
    return won
      ? { ok: true as const, checkpointSeq: nextSeq, claimExpiresAt: nextExpiry }
      : { ok: false as const, code: "conflict" };
  });
}

/** Safe-boundary liveness check: verifies the worker still holds an unfenced, unexpired lease. */
export async function checkTaskLease(
  id: string,
  token: string,
  attempt: number,
  options?: { nowMs?: number },
): Promise<{ ok: true; task: AsyncTaskRow } | { ok: false; code: string }> {
  if (!asyncTasksEnabled()) return { ok: false, code: "disabled" };
  if (!validId(id) || typeof token !== "string" || token.length === 0 || token.length > 64 || !Number.isSafeInteger(attempt) || attempt < 1) {
    return { ok: false, code: "validation" };
  }
  return withTx(async (tx) => {
    const row = await getTask(tx, id);
    if (!row || !["task", "deepagent_parent"].includes(row.kind)) return { ok: false as const, code: "not_found" };
    const at = positiveInt(options?.nowMs) ? options.nowMs : await now(tx);
    if (!await isResumed(tx)) return { ok: false as const, code: "paused" };
    if (row.status === "cancel_requested" || row.status === "cancelled") return { ok: false as const, code: "cancelled" };
    if (row.deadlineAt <= at) return { ok: false as const, code: "deadline" };
    if (row.status !== "running" || row.attempt !== attempt || row.claimToken !== token || row.claimExpiresAt === null || row.claimExpiresAt <= at) {
      return { ok: false as const, code: "stale" };
    }
    return { ok: true as const, task: row };
  });
}

/** Claim one pre-admitted child assignment under the live parent lease. */
export async function cancelTask(id: string): Promise<{ ok: boolean; code: string }> {
  if (!asyncTasksEnabled()) return { ok: false, code: "disabled" };
  if (!validId(id)) return { ok: false, code: "validation" };
  return withTx(async (tx) => {
    const row = await getTask(tx, id);
    if (!row || row.kind !== "task") return { ok: false, code: "not_found" };
    if (TERMINAL.includes(row.status) || row.status === "cancel_requested") return { ok: true, code: "noop" };
    if (!["queued", "running", "paused"].includes(row.status)) return { ok: false, code: "conflict" };
    const at = await now(tx);
    const status = row.status === "running" ? "cancel_requested" : "cancelled";
    return { ok: await transition(tx, row, { status, claimToken: null, claimExpiresAt: null, ...(status === "cancelled" ? { resumeStatus: "pending" } : {}) }, status, at), code: status };
  });
}

/** Completion is accepted only for the current, live, unfenced claim. Optional results are
 * byte-bounded and committed atomically with the terminal transition and event. */
export async function completeTask(
  id: string,
  token: string,
  attempt: number,
  outcome: "succeeded" | "failed",
  resultJson?: string,
  options?: { nowMs?: number },
): Promise<{ ok: boolean; code: string }> {
  if (!asyncTasksEnabled()) return { ok: false, code: "disabled" };
  if (!validId(id) || typeof token !== "string" || token.length > 64 || !Number.isSafeInteger(attempt) || attempt < 1 || !["succeeded", "failed"].includes(outcome)
    || (resultJson !== undefined && (typeof resultJson !== "string" || Buffer.byteLength(resultJson) > 16_384))) return { ok: false, code: "validation" };
  return withTx(async (tx) => {
    const row = await getTask(tx, id);
    if (!row || !["task", "deepagent_parent"].includes(row.kind)) return { ok: false, code: "not_found" };
    const at = positiveInt(options?.nowMs) ? options.nowMs : await now(tx);
    if (!await isResumed(tx) || row.status !== "running" || row.attempt !== attempt || row.claimToken !== token || row.deadlineAt <= at || row.claimExpiresAt === null || row.claimExpiresAt <= at) {
      await transition(tx, row, {}, "completion_rejected", at);
      return { ok: false, code: "stale" };
    }
    const success = await transition(tx, row, { status: outcome, claimToken: null, claimExpiresAt: null, resumeStatus: "pending", ...(resultJson === undefined ? {} : { resultJson }), ...(outcome === "failed" ? { errorCode: "executor_failure" } : {}) }, outcome, at);
    return { ok: success, code: success ? outcome : "conflict" };
  });
}

/** Finish cancellation as a ledger checkpoint; it does not certify external abort. */
export async function settleCancellations(opts?: { nowMs?: number }): Promise<number> {
  if (!asyncTasksEnabled()) return 0;
  return withTx(async (tx) => {
    const at = positiveInt(opts?.nowMs) ? opts.nowMs : await now(tx);
    const rows = await tx.select().from(tasks).where(and(inArray(tasks.kind, ["task", "deepagent_parent", "deepagent_child"]), eq(tasks.status, "cancel_requested"), gt(tasks.deadlineAt, at))).limit(BATCH_SIZE);
    let count = 0;
    for (const row of rows) {
      if (await transition(tx, row, { status: "cancelled", resumeStatus: "pending" }, "cancelled_cleanup_intent", at)) count++;
    }
    return count;
  });
}

/** A bounded maintenance pass; no work executor and no detached promises. */
export async function reconcileBatch(): Promise<{ timedOut: number; expired: number; cancelled: number }> {
  const timedOut = await sweepDeadlines();
  if (!asyncTasksEnabled()) return { timedOut, expired: 0, cancelled: 0 };
  const expired = await reconcileExpiredClaims();
  const cancelled = await settleCancellations();
  return { timedOut, expired, cancelled };
}

/** Bounded deadline-only maintenance: trusted operators must authorize invocation externally.
 * Unlike claims, it remains available with flags off for draining existing rows. */
export async function sweepDeadlines(opts?: { nowMs?: number }): Promise<number> {
  return withTx(async (tx) => {
    const at = positiveInt(opts?.nowMs) ? opts.nowMs : await now(tx);
    const rows = await tx.select().from(tasks).where(and(inArray(tasks.kind, ["task", "deepagent_parent", "deepagent_child"]), inArray(tasks.status, ["queued", "running", "paused", "cancel_requested"]), lte(tasks.deadlineAt, at))).limit(BATCH_SIZE);
    let count = 0;
    for (const row of rows) {
      // Cleanup is an intent, not proof that an external process stopped.
      if (await transition(tx, row, { status: "timed_out", claimToken: null, claimExpiresAt: null, errorCode: "deadline", resumeStatus: "pending" }, "timed_out_cleanup_intent", at)) count++;
    }
    return count;
  });
}

/** Expired claims are not replayed: without an idempotent executor outcome is unknown. */
export async function reconcileExpiredClaims(): Promise<number> {
  if (!asyncTasksEnabled()) return 0;
  return withTx(async (tx) => {
    const at = await now(tx);
    const rows = await tx.select().from(tasks).where(and(inArray(tasks.kind, ["task", "deepagent_parent", "deepagent_child"]), eq(tasks.status, "running"), lte(tasks.claimExpiresAt, at), gt(tasks.deadlineAt, at))).limit(BATCH_SIZE);
    let count = 0;
    for (const row of rows) {
      if (await transition(tx, row, { status: "dead_letter", claimToken: null, claimExpiresAt: null, errorCode: "unsafe_retry", resumeStatus: "pending" }, "dead_letter_escalation", at)) count++;
    }
    return count;
  });
}

/** Global refusal is durable even for an empty task set; missing control is paused. */
async function setControl(status: "paused" | "resumed"): Promise<boolean> {
  if (!asyncTasksEnabled()) return false;
  return withTx(async (tx) => {
    const at = await now(tx);
    const control = await getTask(tx, CONTROL_ID);
    if (!control) {
      await tx.insert(tasks).values({ id: CONTROL_ID, kind: "control", parentKey: CONTROL_ID, launchKey: CONTROL_ID, idempotencyKey: CONTROL_ID, bodyHash: "control", status, deadlineAt: 0, createdAt: at, updatedAt: at });
      await tx.insert(events).values({ taskId: CONTROL_ID, sequence: 0, event: `sdlc.async.${status}`, createdAt: at });
    } else {
      if (control.kind !== "control") return false;
      if (control.status !== status && !await transition(tx, control, { status }, status, at)) return false;
    }
    // Every call processes at most one batch; the sentinel refuses claims even while
    // an operator repeats the call to fence all outstanding work.
    const from = status === "paused" ? ["queued", "running"] : ["paused"];
    const rows = await tx.select().from(tasks).where(and(inArray(tasks.kind, ["task", "deepagent_parent", "deepagent_child"]), inArray(tasks.status, from), gt(tasks.deadlineAt, at))).limit(BATCH_SIZE);
    for (const row of rows) {
      // A running claim may have produced an external effect. It must not be retried.
      const target = status === "paused" ? "paused" : row.attempt > 0 ? "dead_letter" : "queued";
      await transition(tx, row, { status: target, claimToken: null, claimExpiresAt: null, ...(target === "dead_letter" ? { errorCode: "unsafe_retry", resumeStatus: "pending" } : {}) }, target === "dead_letter" ? "dead_letter_escalation" : target, at);
    }
    return true;
  });
}

export async function pauseBackgroundTasks(): Promise<boolean> { return setControl("paused"); }
export async function resumeBackgroundTasks(): Promise<boolean> { return setControl("resumed"); }
