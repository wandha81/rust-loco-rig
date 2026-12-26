import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { MeetingWorkerConfig } from "@/features/meetings/infrastructure/worker-config";
import { runMeetingMaintenance, runRemoteClaimRecovery } from "@/features/meetings/infrastructure/worker-pool";

const log = (event: Record<string, unknown>) => process.stdout.write(`${JSON.stringify(event)}\n`);

/**
 * Supervise one process per slot.
 *
 * Processes, not in-process loops: the app shares one libSQL client, so two claim loops in
 * one process would overlap transactions on the same connection. Each child gets its own
 * client; the supervisor keeps only maintenance and lifecycle. A crashed child is restarted
 * with bounded backoff, and shutdown drains in-flight runs instead of abandoning them.
 */
export async function runMeetingPool(config: MeetingWorkerConfig): Promise<void> {
  const scriptPath = fileURLToPath(new URL("./worker.ts", import.meta.url));
  const baseId = `meeting-worker-${process.pid}`;
  const controller = new AbortController();
  const children = new Set<{ child: ChildProcess; workerId: string }>();
  const restartTimers = new Set<ReturnType<typeof setTimeout>>();
  let shuttingDown = false;
  let resolveDrained: () => void = () => {};
  const drained = new Promise<void>((resolve) => {
    resolveDrained = resolve;
  });

  const maybeDrained = () => {
    if (shuttingDown && children.size === 0) resolveDrained();
  };

  const spawnSlot = (index: number, restarts = 0) => {
    const workerId = `${baseId}-${index + 1}`;
    const child = spawn(
      process.execPath,
      [...process.execArgv, scriptPath, "--slot", workerId],
      { stdio: "inherit", env: process.env },
    );
    const record = { child, workerId };
    children.add(record);
    log({ event: "meeting.worker.slot_start", workerId, pid: child.pid });

    child.on("error", (error) => {
      log({ event: "meeting.worker.slot_error", workerId, error: error instanceof Error ? error.name : "Error" });
    });

    child.on("exit", (code, signal) => {
      children.delete(record);
      log({ event: "meeting.worker.slot_exit", workerId, code, signal });
      if (shuttingDown) {
        maybeDrained();
        return;
      }
      const delay = Math.min(1_000 * 2 ** restarts, 30_000);
      const timer = setTimeout(() => {
        restartTimers.delete(timer);
        spawnSlot(index, restarts + 1);
      }, delay);
      restartTimers.add(timer);
      log({ event: "meeting.worker.slot_restart", workerId, delayMs: delay });
    });
  };

  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log({ event: "meeting.worker.pool_signal", signal, slots: children.size });
    controller.abort();
    for (const timer of restartTimers) clearTimeout(timer);
    restartTimers.clear();
    for (const { child } of children) child.kill("SIGTERM");

    // A slot may be inside a model call; give it time to finish, then force the process.
    const hardKill = setTimeout(() => {
      for (const { child } of children) child.kill("SIGKILL");
    }, 30_000);
    hardKill.unref();
  };

  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));

  log({
    event: "meeting.worker.pool_start",
    baseId,
    concurrency: config.concurrency,
    pollMs: config.pollMs,
    expireIntervalMs: config.expireIntervalMs,
    pruneIntervalMs: config.pruneIntervalMs,
  });

  for (let index = 0; index < config.concurrency; index += 1) spawnSlot(index);

  // Both loops are sequential and share the supervisor's abort signal, so shutdown stops them together.
  await Promise.all([
    runMeetingMaintenance({ config, signal: controller.signal }),
    runRemoteClaimRecovery({ signal: controller.signal }),
  ]);
  if (shuttingDown) await drained;
  log({ event: "meeting.worker.pool_stop", baseId });
}
