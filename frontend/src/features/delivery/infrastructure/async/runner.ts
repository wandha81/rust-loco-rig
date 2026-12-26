import "server-only";
import { and, eq, gt, inArray, lte } from "drizzle-orm";
import { agentAsyncTasks as tasks } from "@/platform/db/schema/index";
import { emitAsyncAuditEvent } from "./audit";
import { asyncTasksEnabled } from "./flags";
import {
  ASYNC_TERMINAL_STATUSES,
  checkTaskLease,
  claimNextQueuedTask,
  claimTask,
  completeTask,
  readAsyncNow,
  runInAsyncTx,
  saveTaskCheckpoint,
  settleCancellations,
  sweepDeadlines,
  transitionAsyncTask,
  type AsyncTaskRow,
  type AsyncTx,
} from "./tasks";

/** Bounded reconciliation pass limits (ADR-0005 Decision 2 & CR-3C plan §5 WP-C2.2). */
export const RUNNER_MAX_BATCH = 32;
export const RUNNER_MAX_CONCURRENCY = 2;
export const RUNNER_WALL_BUDGET_MS = 30_000;

export interface ReconcileOptions {
  /** Injectable deterministic clock (epoch ms) for tests/offline QA; defaults to SQLite DB clock. */
  nowMs?: number;
  /** Explicit retry-safety classifier; defaults to fail-closed `() => false` (D-C2.2). */
  isRetrySafe?: (row: AsyncTaskRow) => boolean;
  /** Wall-clock budget for this pass, clamped to `<= RUNNER_WALL_BUDGET_MS`. */
  budgetMs?: number;
  /** Max rows to inspect per pass, clamped to `<= RUNNER_MAX_BATCH`. */
  limit?: number;
  /** Optional receipt-kind allowlist; omitted preserves the legacy task kinds. */
  resumeKinds?: readonly string[];
}

export type ParentResumptionHandler = (
  tx: AsyncTx,
  row: AsyncTaskRow,
) => Promise<{ applied: boolean }>;

const ROLLBACK_RESUMPTION = Symbol("rollback_resumption");

function clampLimit(limit?: number): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) return RUNNER_MAX_BATCH;
  return Math.min(RUNNER_MAX_BATCH, Math.max(1, Math.trunc(limit)));
}

function clampBudgetMs(budgetMs?: number): number {
  if (typeof budgetMs !== "number" || !Number.isFinite(budgetMs)) return RUNNER_WALL_BUDGET_MS;
  return Math.min(RUNNER_WALL_BUDGET_MS, Math.max(1, Math.trunc(budgetMs)));
}

function validClock(nowMs?: number): nowMs is number {
  return typeof nowMs === "number" && Number.isSafeInteger(nowMs) && nowMs > 0;
}

/**
 * Reconciles expired running claims within a single bounded pass.
 *
 * Only tasks explicitly classified retry-safe by `isRetrySafe` with remaining attempts
 * (`attempt < maxAttempts`) are reclaimed (`running -> queued`); unknown/default or
 * exhausted tasks escalate to `dead_letter`.
 */
export async function reconcileExpiredClaimsWithPolicy(
  opts?: ReconcileOptions,
): Promise<{ reclaimed: number; deadLettered: number }> {
  if (!asyncTasksEnabled()) return { reclaimed: 0, deadLettered: 0 };
  const limit = clampLimit(opts?.limit);
  const wallDeadline = Date.now() + clampBudgetMs(opts?.budgetMs);
  const isRetrySafe = typeof opts?.isRetrySafe === "function" ? opts.isRetrySafe : () => false;

  return runInAsyncTx(async (tx) => {
    const at = validClock(opts?.nowMs) ? opts.nowMs : await readAsyncNow(tx);
    const rows = await tx
      .select()
      .from(tasks)
      .where(
        and(
          inArray(tasks.kind, ["task", "deepagent_parent", "deepagent_child"]),
          eq(tasks.status, "running"),
          lte(tasks.claimExpiresAt, at),
          gt(tasks.deadlineAt, at),
        ),
      )
      .limit(limit);

    let reclaimed = 0;
    let deadLettered = 0;

    for (const row of rows) {
      if (Date.now() > wallDeadline) break;
      const safe = Boolean(isRetrySafe(row));
      if (safe && row.attempt < row.maxAttempts) {
        const won = await transitionAsyncTask(
          tx,
          row,
          { status: "queued", claimToken: null, claimExpiresAt: null, errorCode: null },
          "reclaimed",
          at,
        );
        if (won) {
          reclaimed++;
          emitAsyncAuditEvent("sdlc.async.reclaimed", { taskId: row.id, attempt: row.attempt, maxAttempts: row.maxAttempts });
        }
      } else {
        const errorCode = safe ? "exhausted" : "unsafe_retry";
        const won = await transitionAsyncTask(
          tx,
          row,
          { status: "dead_letter", claimToken: null, claimExpiresAt: null, errorCode, resumeStatus: "pending" },
          "dead_letter_escalation",
          at,
        );
        if (won) {
          deadLettered++;
          emitAsyncAuditEvent("sdlc.async.dead_letter_escalation", { taskId: row.id, attempt: row.attempt, errorCode });
        }
      }
    }

    return { reclaimed, deadLettered };
  });
}

/**
 * Delivers pending terminal parent resumptions transactionally and at most once per task.
 *
 * Each candidate task runs inside one `BEGIN IMMEDIATE` transaction that performs the CAS
 * `resumeStatus: "pending" -> "resumed"`, appends `sdlc.async.parent_resumed`, and invokes
 * the caller's idempotent local receipt `handler(tx, row)`. If the handler throws or returns
 * `{ applied: false }`, the entire transaction rolls back and `resumeStatus` remains `"pending"`.
 */
export async function consumePendingResumptions(
  handler: ParentResumptionHandler,
  opts?: { nowMs?: number; limit?: number; budgetMs?: number; kinds?: readonly string[] },
): Promise<{ resumed: number; failed: number }> {
  if (!asyncTasksEnabled() || typeof handler !== "function") return { resumed: 0, failed: 0 };
  const limit = clampLimit(opts?.limit);
  const wallDeadline = Date.now() + clampBudgetMs(opts?.budgetMs);

  const candidates = await runInAsyncTx(async (tx) =>
    tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          inArray(tasks.kind, opts?.kinds?.length ? [...opts.kinds] : ["task", "deepagent_parent"]),
          inArray(tasks.status, [...ASYNC_TERMINAL_STATUSES]),
          eq(tasks.resumeStatus, "pending"),
        ),
      )
      .limit(limit),
  );

  let resumed = 0;
  let failed = 0;

  for (const candidate of candidates) {
    if (Date.now() > wallDeadline) break;
    try {
      const outcome = await runInAsyncTx(async (tx) => {
        const [row] = await tx.select().from(tasks).where(eq(tasks.id, candidate.id)).limit(1);
        if (!row || !(opts?.kinds?.length ? opts.kinds : ["task", "deepagent_parent"]).includes(row.kind)
          || row.resumeStatus !== "pending") return "skipped" as const;
        if (!(ASYNC_TERMINAL_STATUSES as readonly string[]).includes(row.status)) return "skipped" as const;

        const at = validClock(opts?.nowMs) ? opts.nowMs : await readAsyncNow(tx);
        const won = await transitionAsyncTask(tx, row, { resumeStatus: "resumed" }, "parent_resumed", at);
        if (!won) return "skipped" as const;

        const handled = await handler(tx, row);
        if (!handled || handled.applied !== true) {
          throw ROLLBACK_RESUMPTION;
        }
        return "resumed" as const;
      });
      if (outcome === "resumed") {
        resumed++;
        emitAsyncAuditEvent("sdlc.async.parent_resumed", { taskId: candidate.id });
      }
    } catch {
      failed++;
      emitAsyncAuditEvent("sdlc.async.resumption_failed", { taskId: candidate.id, errorCode: "resumption_failed" });
    }
  }

  return { resumed, failed };
}

/**
 * Bounded reconciliation orchestration pass.
 *
 * Always awaits every step (no detached promises, no timers, no subprocesses).
 * Deadline sweeping stays callable when flags are off for operator drain;
 * claim reclaim, cancellation settlement, and parent resumption require both flags on.
 */
export async function runBoundedReconcile(
  opts?: ReconcileOptions & { onResume?: ParentResumptionHandler },
): Promise<{
  timedOut: number;
  reclaimed: number;
  deadLettered: number;
  cancelled: number;
  resumed: number;
}> {
  const clockOpt = validClock(opts?.nowMs) ? { nowMs: opts.nowMs } : undefined;
  const timedOut = await sweepDeadlines(clockOpt);
  if (!asyncTasksEnabled()) {
    return { timedOut, reclaimed: 0, deadLettered: 0, cancelled: 0, resumed: 0 };
  }

  const wallDeadline = Date.now() + clampBudgetMs(opts?.budgetMs);
  const remaining = () => Math.max(1, wallDeadline - Date.now());

  const { reclaimed, deadLettered } = await reconcileExpiredClaimsWithPolicy({
    ...opts,
    budgetMs: remaining(),
  });
  const cancelled = Date.now() <= wallDeadline ? await settleCancellations(clockOpt) : 0;
  let resumed = 0;
  if (typeof opts?.onResume === "function" && Date.now() <= wallDeadline) {
    const result = await consumePendingResumptions(opts.onResume, {
      nowMs: opts.nowMs,
      limit: opts.limit,
      budgetMs: remaining(),
      ...(opts.resumeKinds ? { kinds: opts.resumeKinds } : {}),
    });
    resumed = result.resumed;
  }

  return { timedOut, reclaimed, deadLettered, cancelled, resumed };
}

export interface DurableWorkerContext {
  task: AsyncTaskRow;
  token: string;
  attempt: number;
  checkpointJson: string | null;
  checkpointSeq: number;
  saveCheckpoint: (
    checkpointJson: string,
    opts?: { extendLeaseMs?: number; nowMs?: number },
  ) => Promise<{ ok: true; checkpointSeq: number; claimExpiresAt: number } | { ok: false; code: string }>;
  checkLease: (opts?: { nowMs?: number }) => Promise<{ ok: true; task: AsyncTaskRow } | { ok: false; code: string }>;
}

export type DurableTaskExecutor = (
  ctx: DurableWorkerContext,
) => Promise<{ outcome: "succeeded" | "failed"; resultJson?: string }>;

export interface ExecuteClaimedTaskResult {
  status: "completed" | "failed" | "fenced" | "not_claimable" | "disabled";
  taskId?: string;
  attempt?: number;
  code: string;
}

/**
 * Explicit, single-task durable worker integration seam (no daemon, timer, or HTTP wiring).
 *
 * Atomically claims either `taskId` or the oldest eligible queued task with a bounded lease,
 * passes a fenced checkpoint/liveness context to `executor`, rechecks lease/deadline/cancellation
 * at safe boundaries, and commits the terminal outcome only if the claim is still live.
 */
export async function executeClaimedTask(
  executor: DurableTaskExecutor,
  opts?: {
    taskId?: string;
    leaseMs?: number;
    kinds?: readonly string[];
    nowMs?: () => number;
  },
): Promise<ExecuteClaimedTaskResult> {
  if (!asyncTasksEnabled()) return { status: "disabled", code: "disabled" };
  if (typeof executor !== "function") return { status: "not_claimable", code: "validation" };

  const clock = typeof opts?.nowMs === "function" ? opts.nowMs : undefined;
  const claimNow = clock ? clock() : undefined;

  let task: AsyncTaskRow | undefined;
  let token: string;
  let attempt: number;

  if (opts?.taskId) {
    const claimed = await claimTask(opts.taskId, {
      ...(opts.leaseMs !== undefined ? { leaseMs: opts.leaseMs } : {}),
      ...(claimNow !== undefined ? { nowMs: claimNow } : {}),
    });
    if (!claimed.ok) {
      return { status: "not_claimable", taskId: opts.taskId, code: claimed.code };
    }
    token = claimed.token;
    attempt = claimed.attempt;
    const loaded = await checkTaskLease(opts.taskId, token, attempt, claimNow !== undefined ? { nowMs: claimNow } : undefined);
    if (!loaded.ok) {
      return { status: "fenced", taskId: opts.taskId, attempt, code: loaded.code };
    }
    task = loaded.task;
  } else {
    const claimed = await claimNextQueuedTask({
      ...(opts?.leaseMs !== undefined ? { leaseMs: opts.leaseMs } : {}),
      ...(opts?.kinds ? { kinds: opts.kinds } : {}),
      ...(claimNow !== undefined ? { nowMs: claimNow } : {}),
    });
    if (!claimed.ok) {
      return { status: "not_claimable", code: claimed.code };
    }
    task = claimed.task;
    token = claimed.token;
    attempt = claimed.attempt;
  }

  let currentCheckpointJson = task.checkpointJson;
  let currentCheckpointSeq = task.checkpointSeq;

  const ctx: DurableWorkerContext = {
    task,
    token,
    attempt,
    get checkpointJson() {
      return currentCheckpointJson;
    },
    get checkpointSeq() {
      return currentCheckpointSeq;
    },
    saveCheckpoint: async (checkpointJson, cpOpts) => {
      const at = cpOpts?.nowMs ?? (clock ? clock() : undefined);
      const res = await saveTaskCheckpoint(task.id, token, attempt, checkpointJson, {
        ...(cpOpts?.extendLeaseMs !== undefined ? { extendLeaseMs: cpOpts.extendLeaseMs } : {}),
        ...(at !== undefined ? { nowMs: at } : {}),
      });
      if (res.ok) {
        currentCheckpointJson = checkpointJson;
        currentCheckpointSeq = res.checkpointSeq;
      }
      return res;
    },
    checkLease: async (leaseOpts) => {
      const at = leaseOpts?.nowMs ?? (clock ? clock() : undefined);
      return checkTaskLease(task.id, token, attempt, at !== undefined ? { nowMs: at } : undefined);
    },
  };

  let execResult: { outcome: "succeeded" | "failed"; resultJson?: string };
  try {
    execResult = await executor(ctx);
  } catch {
    execResult = { outcome: "failed" };
  }

  const commitNow = clock ? clock() : undefined;
  const committed = await completeTask(
    task.id,
    token,
    attempt,
    execResult.outcome,
    execResult.resultJson,
    commitNow !== undefined ? { nowMs: commitNow } : undefined,
  );
  if (!committed.ok) {
    emitAsyncAuditEvent("sdlc.async.completion_rejected", { taskId: task.id, attempt, errorCode: committed.code });
    return { status: "fenced", taskId: task.id, attempt, code: committed.code };
  }

  emitAsyncAuditEvent(execResult.outcome === "succeeded" ? "sdlc.async.succeeded" : "sdlc.async.failed", {
    taskId: task.id,
    attempt,
  });
  return {
    status: execResult.outcome === "succeeded" ? "completed" : "failed",
    taskId: task.id,
    attempt,
    code: committed.code,
  };
}
