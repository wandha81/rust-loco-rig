/**
 * Shared poll-loop wiring for the delegation durable workers.
 *
 * Both loops (project delegation runs, durable phase reviews) claim at most one unit of work
 * per iteration, report the result as one JSON line, and sleep only when nothing was claimed.
 * The loop owns signals and lifecycle logging; each worker supplies its own claim function and
 * event prefix so the emitted event names stay per-worker.
 */

import { envValue } from "@/platform/config/env";
export interface WatchLoopResultShape {
  claimed: boolean;
  completed: boolean;
  code?: string;
}

/** Poll interval from the environment, clamped to [1s, 60s] with a 5s default. */
export function workerPollMs(envName: string): number {
  return Math.min(60_000, Math.max(1_000, Number(envValue(envName) ?? 5_000) || 5_000));
}

export async function runWatchLoop<R extends WatchLoopResultShape>(opts: {
  workerId: string;
  pollMs: number;
  /** Event prefix, e.g. `"project_delegation.worker"` or `"sdlc.worker"`. */
  eventPrefix: string;
  processNext: (workerId: string) => Promise<R>;
}): Promise<void> {
  const { workerId, pollMs, eventPrefix, processNext } = opts;
  const controller = new AbortController();
  const stop = (signal: string) => {
    process.stdout.write(`${JSON.stringify({ event: `${eventPrefix}.signal`, workerId, signal })}\n`);
    controller.abort();
  };
  process.once("SIGINT", () => stop("SIGINT"));
  process.once("SIGTERM", () => stop("SIGTERM"));

  process.stdout.write(`${JSON.stringify({ event: `${eventPrefix}.start`, workerId, pollMs })}\n`);
  while (!controller.signal.aborted) {
    let result: R;
    try {
      result = await processNext(workerId);
    } catch (error) {
      result = { claimed: false, completed: false, code: error instanceof Error ? error.name : "worker_error" } as R;
    }
    process.stdout.write(`${JSON.stringify({ workerId, ...result })}\n`);
    if (!result.claimed && !controller.signal.aborted) {
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  }
  process.stdout.write(`${JSON.stringify({ event: `${eventPrefix}.stop`, workerId })}\n`);
}
