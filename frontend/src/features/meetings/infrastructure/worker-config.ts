/**
 * Environment configuration for the durable meeting worker.
 *
 * The worker can run in two modes:
 *
 *   - `pool` (default): stay alive, run `concurrency` claim loops, poll when idle, and run
 *     expiry/pruning maintenance on their own intervals.
 *   - `once`: process at most one run and exit, preserving the old single-unit-of-work
 *     behavior for tests, cron jobs and one-off drains.
 *
 * Invalid or out-of-range values fall back to a safe default rather than silently changing
 * the worker's behavior or unbounded fan-out. This module is dependency-free so the parsing
 * rules can be unit-tested without Next, the database or a model provider.
 */

export const MEETING_WORKER_DEFAULT_CONCURRENCY = 2;
export const MEETING_WORKER_MAX_CONCURRENCY = 32;
export const MEETING_WORKER_DEFAULT_POLL_MS = 2_000;
export const MEETING_WORKER_DEFAULT_EXPIRE_INTERVAL_MS = 5 * 60_000;
export const MEETING_WORKER_DEFAULT_PRUNE_INTERVAL_MS = 60 * 60_000;

export type MeetingWorkerMode = "pool" | "once";

export interface MeetingWorkerConfig {
  mode: MeetingWorkerMode;
  /** Number of supervised worker processes (each one claim slot). */
  concurrency: number;
  /** How long an idle loop waits before asking for another run. */
  pollMs: number;
  /** How often stale `awaiting_human`/`queued` runs are expired. */
  expireIntervalMs: number;
  /** How often terminal runs and captured approval events are pruned. */
  pruneIntervalMs: number;
  /** Optional bounds forwarded to the supervisor graph. */
  maxTurns?: number;
  maxTurnsPerParticipant?: number;
}

function intEnv(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === undefined) return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < min || value > max) return fallback;
  return value;
}

function optionalIntEnv(raw: string | undefined, min: number, max: number): number | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < min || value > max) return undefined;
  return value;
}

export function readMeetingWorkerConfig(
  env: Record<string, string | undefined> = process.env,
): MeetingWorkerConfig {
  const mode: MeetingWorkerMode = (env.MEETING_WORKER_MODE ?? "").trim().toLowerCase() === "once" ? "once" : "pool";

  const config: MeetingWorkerConfig = {
    mode,
    concurrency: intEnv(env.MEETING_WORKER_CONCURRENCY, MEETING_WORKER_DEFAULT_CONCURRENCY, 1, MEETING_WORKER_MAX_CONCURRENCY),
    pollMs: intEnv(env.MEETING_WORKER_POLL_MS, MEETING_WORKER_DEFAULT_POLL_MS, 250, 600_000),
    expireIntervalMs: intEnv(
      env.MEETING_WORKER_EXPIRE_INTERVAL_MS,
      MEETING_WORKER_DEFAULT_EXPIRE_INTERVAL_MS,
      1_000,
      86_400_000,
    ),
    pruneIntervalMs: intEnv(
      env.MEETING_WORKER_PRUNE_INTERVAL_MS,
      MEETING_WORKER_DEFAULT_PRUNE_INTERVAL_MS,
      60_000,
      2_592_000_000,
    ),
  };

  const maxTurns = optionalIntEnv(env.MEETING_WORKER_MAX_TURNS, 1, 1_000);
  const maxTurnsPerParticipant = optionalIntEnv(env.MEETING_WORKER_MAX_TURNS_PER_PARTICIPANT, 1, 1_000);
  if (maxTurns !== undefined) config.maxTurns = maxTurns;
  if (maxTurnsPerParticipant !== undefined) config.maxTurnsPerParticipant = maxTurnsPerParticipant;

  return config;
}

/** The optional graph bounds, shaped for `processNextMeetingRun`. */
export function meetingWorkerBounds(config: MeetingWorkerConfig): {
  maxTurns?: number;
  maxTurnsPerParticipant?: number;
} {
  return {
    ...(config.maxTurns !== undefined ? { maxTurns: config.maxTurns } : {}),
    ...(config.maxTurnsPerParticipant !== undefined ? { maxTurnsPerParticipant: config.maxTurnsPerParticipant } : {}),
  };
}
