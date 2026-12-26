import "server-only";
import { processNextMeetingRun, type MeetingWorkerResult } from "@/features/meetings/infrastructure/worker";
import { expireStaleMeetingRuns, pruneTerminalMeetingRuns } from "@/features/meetings/infrastructure/runtime-store";
import { pruneApprovalChannelEvents, reconcileExpiredRemoteJobClaims } from "@/features/approvals/server/store-actions";
import { meetingWorkerBounds, type MeetingWorkerConfig } from "@/features/meetings/infrastructure/worker-config";

/**
 * Long-lived meeting worker primitives.
 *
 * A slot is one claim loop that owns one durable run at a time. The durable queue's
 * compare-and-set claim keeps slots safe against each other and against other processes.
 *
 * Slots are meant to run in separate processes, not as concurrent loops in one process:
 * the app shares a single libSQL client, and overlapping transactions on that one
 * connection fail. The pool supervisor in `src/workers/meetings/pool.ts` therefore spawns
 * one process per slot, each with its own client.
 *
 * Shutdown is cooperative: aborting the signal stops new claims and lets an in-flight run
 * finish, because abandoning a graph mid-step is worse than draining one run.
 */

export type MeetingWorkerPoolEvent = {
  event: string;
  workerId?: string;
  [key: string]: unknown;
};

export interface MeetingWorkerSignalOptions {
  signal?: AbortSignal;
  /** Structured event sink; defaults to one JSON line per event on stdout. */
  log?: (event: MeetingWorkerPoolEvent) => void;
}

export interface MeetingWorkerSlotOptions extends MeetingWorkerSignalOptions {
  workerId: string;
  config: MeetingWorkerConfig;
}

export interface MeetingWorkerMaintenanceOptions extends MeetingWorkerSignalOptions {
  config: MeetingWorkerConfig;
}

function defaultLog(event: MeetingWorkerPoolEvent): void {
  process.stdout.write(`${JSON.stringify(event)}\n`);
}

/** A cancellable sleep so aborting a slot does not wait out a full poll interval. */
export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal?.addEventListener("abort", finish, { once: true });
  });
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "Error";
}

/**
 * One claim loop. Process at most one run at a time; sleep when the queue is empty.
 * A thrown claim/DB error is logged and retried after the poll interval, so a transient
 * busy/lock error does not kill the slot.
 */
export async function runMeetingWorkerSlot(options: MeetingWorkerSlotOptions): Promise<void> {
  const { workerId, config, signal } = options;
  const log = options.log ?? defaultLog;
  const bounds = meetingWorkerBounds(config);

  while (!signal?.aborted) {
    let result: MeetingWorkerResult;
    try {
      result = await processNextMeetingRun(workerId, bounds);
    } catch (error) {
      log({ event: "meeting.worker.error", workerId, error: errorName(error) });
      await abortableSleep(config.pollMs, signal);
      continue;
    }

    if (result.code === "idle") {
      await abortableSleep(config.pollMs, signal);
      continue;
    }
    log({ event: "meeting.worker.result", workerId, ...result });
  }

  log({ event: "meeting.worker.stopped", workerId });
}

/**
 * Expire stale interrupts and prune terminal history on their own intervals. Runs in the
 * supervisor process, separate from the slots, so its DB work never shares a connection
 * with a claiming slot.
 */
export async function runMeetingMaintenance(options: MeetingWorkerMaintenanceOptions): Promise<void> {
  const { config, signal } = options;
  const log = options.log ?? defaultLog;

  // Tick at the shorter interval but only do each job when its own interval is due, so a
  // frequent expiry check never forces an equally frequent prune (or vice versa).
  const tick = Math.min(config.expireIntervalMs, config.pruneIntervalMs);
  let nextExpireAt = 0;
  let nextPruneAt = 0;

  while (!signal?.aborted) {
    const now = Date.now();

    if (now >= nextExpireAt) {
      nextExpireAt = now + config.expireIntervalMs;
      try {
        const expired = await expireStaleMeetingRuns();
        if (expired > 0) log({ event: "meeting.worker.expired", expired });
      } catch (error) {
        log({ event: "meeting.worker.expire_error", error: errorName(error) });
      }
    }

    if (now >= nextPruneAt) {
      nextPruneAt = now + config.pruneIntervalMs;
      try {
        const runs = await pruneTerminalMeetingRuns();
        const captures = await pruneApprovalChannelEvents();
        if (runs > 0 || captures > 0) log({ event: "meeting.worker.pruned", runs, captures });
      } catch (error) {
        log({ event: "meeting.worker.prune_error", error: errorName(error) });
      }
    }

    await abortableSleep(tick, signal);
  }

  log({ event: "meeting.worker.maintenance_stopped" });
}

/** Cadence of the expired remote-approval-claim pass. A lease is two minutes, so this bounds recovery lag. */
export const REMOTE_CLAIM_RECOVERY_INTERVAL_MS = 60_000;
export const REMOTE_CLAIM_RECOVERY_LIMIT = 50;

export interface RemoteClaimRecoveryOptions extends MeetingWorkerSignalOptions {
  intervalMs?: number;
  limit?: number;
  /** Injectable pass; defaults to the production reconciler. */
  reconcile?: (now: Date, limit: number) => Promise<number>;
}

/**
 * Scheduled recovery for remote approval jobs whose claim lease expired (for example, after a
 * process was killed mid-action). Each pass fails expired claims with `lease_expired`; it never
 * requeues or replays the external action. Passes are sequential, so they never overlap, and a
 * thrown pass is logged and retried on the next tick. Runs in the pool supervisor only.
 */
export async function runRemoteClaimRecovery(options: RemoteClaimRecoveryOptions = {}): Promise<void> {
  const { signal } = options;
  const log = options.log ?? defaultLog;
  const intervalMs = options.intervalMs ?? REMOTE_CLAIM_RECOVERY_INTERVAL_MS;
  const limit = options.limit ?? REMOTE_CLAIM_RECOVERY_LIMIT;
  const reconcile = options.reconcile ?? reconcileExpiredRemoteJobClaims;

  while (!signal?.aborted) {
    try {
      const recovered = await reconcile(new Date(), limit);
      if (recovered > 0) log({ event: "remote.claim.recovered", recovered });
    } catch (error) {
      log({ event: "remote.claim.recovery_error", error: errorName(error) });
    }
    await abortableSleep(intervalMs, signal);
  }

  log({ event: "remote.claim.recovery_stopped" });
}
