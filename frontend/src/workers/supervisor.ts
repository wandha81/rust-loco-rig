import { spawn as nodeSpawn, type ChildProcess } from "node:child_process";

/**
 * Lifecycle for the combined durable worker supervisor (`src/workers/index.ts`).
 *
 * Each worker runs in its own child process; the supervisor owns only lifecycle, restart backoff
 * and graceful shutdown. Every child is finalized exactly once, through whichever terminal signal
 * arrives first: `exit`, or an `error` that proves the process never started (no pid). Node does not
 * guarantee `exit` after a failed spawn, so the `error` path must restart on its own. Other `error`
 * events (a failed kill or send) do not prove the child stopped, so they are logged and we keep
 * waiting for `exit`.
 *
 * Dependencies (spawn, timers, log) are injectable so lifecycle tests run without real processes
 * or real backoff waits.
 */

export const RESTART_BASE_MS = 1_000;
export const RESTART_MAX_MS = 30_000;
export const SHUTDOWN_ESCALATION_MS = 30_000;

export function restartDelayMs(restarts: number): number {
  return Math.min(RESTART_BASE_MS * 2 ** restarts, RESTART_MAX_MS);
}

export interface WorkerSpec {
  name: string;
  /** Entrypoint path (absolute, resolved by the composition root) passed through `resolveScript`. */
  script: string;
  args: string[];
}

export type WorkerSupervisorLog = (event: Record<string, unknown>) => void;

export interface WorkerSupervisorDeps {
  workers: WorkerSpec[];
  execPath?: string;
  execArgv?: readonly string[];
  env?: NodeJS.ProcessEnv;
  spawn?: typeof nodeSpawn;
  log?: WorkerSupervisorLog;
  setTimeout?: typeof setTimeout;
  clearTimeout?: typeof clearTimeout;
  resolveScript?: (script: string) => string;
  escalationMs?: number;
}

interface WorkerRecord {
  spec: WorkerSpec;
  restarts: number;
  settled: boolean;
  child?: ChildProcess;
}

type FinalizeOutcome =
  | { spawnFailed: true; error: string; code: string | undefined }
  | { spawnFailed?: false; code: number | null; signal: string | null };

const defaultLog: WorkerSupervisorLog = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
const errorName = (error: unknown): string => (error instanceof Error ? error.name : "Error");
const errorCode = (error: unknown): string | undefined =>
  error && typeof error === "object" && "code" in error ? String(error.code) : undefined;
/** The composition root resolves worker entrypoints to absolute paths; identity by default. */
const defaultResolveScript = (script: string): string => script;

export function createWorkerSupervisor({
  workers,
  execPath = process.execPath,
  execArgv = process.execArgv,
  env = process.env,
  spawn = nodeSpawn,
  log = defaultLog,
  setTimeout: schedule = globalThis.setTimeout,
  clearTimeout: cancel = globalThis.clearTimeout,
  resolveScript = defaultResolveScript,
  escalationMs = SHUTDOWN_ESCALATION_MS,
}: WorkerSupervisorDeps) {
  /** worker name -> the record of the child currently tracked for it */
  const children = new Map<string, WorkerRecord>();
  const restartTimers = new Set<ReturnType<typeof setTimeout>>();
  let shuttingDown = false;
  let resolveDrained: () => void = () => {};
  const drained = new Promise<void>((resolve) => {
    resolveDrained = resolve;
  });

  function maybeDrained() {
    if (shuttingDown && children.size === 0) resolveDrained();
  }

  /**
   * Terminal bookkeeping for one child attempt. Idempotent per record: a duplicate notification
   * (for example `error` then `exit`) is ignored, and an old record never removes its replacement.
   */
  function finalize(record: WorkerRecord, outcome: FinalizeOutcome) {
    if (record.settled) return;
    record.settled = true;
    const { spec, restarts } = record;
    if (children.get(spec.name) === record) children.delete(spec.name);

    if (outcome.spawnFailed) {
      log({ event: "workers.child_spawn_failed", worker: spec.name, error: outcome.error, code: outcome.code, restarts });
    } else {
      log({ event: "workers.child_exit", worker: spec.name, code: outcome.code, signal: outcome.signal });
    }

    if (shuttingDown) {
      maybeDrained();
      return;
    }
    scheduleRestart(spec, restarts);
  }

  function scheduleRestart(spec: WorkerSpec, restarts: number) {
    const delay = restartDelayMs(restarts);
    const timer = schedule(() => {
      restartTimers.delete(timer);
      spawnWorker(spec, restarts + 1);
    }, delay);
    restartTimers.add(timer);
    log({ event: "workers.child_restart", worker: spec.name, delayMs: delay });
  }

  function spawnWorker(spec: WorkerSpec, restarts = 0) {
    if (shuttingDown) return;
    const record: WorkerRecord = { spec, restarts, settled: false };

    let child: ChildProcess;
    try {
      child = spawn(execPath, [...execArgv, resolveScript(spec.script), ...spec.args], {
        stdio: "inherit",
        env,
      });
    } catch (error) {
      // Synchronous spawn failure: no child exists, so there is nothing to wait for.
      finalize(record, { spawnFailed: true, error: errorName(error), code: errorCode(error) });
      return;
    }

    record.child = child;
    children.set(spec.name, record);
    log({ event: "workers.child_start", worker: spec.name, pid: child.pid, restarts });

    child.on("error", (error) => {
      if (record.settled) return;
      if (child.pid === undefined) {
        // The process never started, so `exit` may never come. Finalize now.
        finalize(record, { spawnFailed: true, error: errorName(error), code: errorCode(error) });
        return;
      }
      // The process exists, so this error (failed kill or send) does not prove it stopped.
      log({ event: "workers.child_error", worker: spec.name, error: errorName(error) });
    });

    child.on("exit", (code, signal) => {
      finalize(record, { code, signal });
    });
  }

  function shutdown(signal: string) {
    if (shuttingDown) return;
    shuttingDown = true;
    log({ event: "workers.signal", signal, children: children.size });

    // Cancel pending restarts so no replacement is spawned after shutdown begins.
    for (const timer of restartTimers) cancel(timer);
    restartTimers.clear();

    for (const { child } of children.values()) child?.kill("SIGTERM");

    // Escalation for children that ignore SIGTERM. Unref'd so it never keeps the process alive.
    const hardKill = schedule(() => {
      for (const { child } of children.values()) child?.kill("SIGKILL");
    }, escalationMs);
    hardKill.unref();

    // With no children tracked, nothing else would ever resolve the drain.
    maybeDrained();
  }

  return {
    drained,
    shutdown,
    start() {
      log({ event: "workers.start", workers: workers.map((worker) => worker.name) });
      for (const spec of workers) spawnWorker(spec);
    },
    /** Names of workers that currently have a live tracked child. Read-only, for diagnostics and tests. */
    tracked() {
      return [...children.keys()];
    },
    /** Number of pending restart timers. Read-only, for diagnostics and tests. */
    pendingRestarts() {
      return restartTimers.size;
    },
  };
}

export type WorkerSupervisor = ReturnType<typeof createWorkerSupervisor>;
