// Quiet dotenv before it loads, then load `.env` before any app module reads the environment —
// the same contract as rimora-tool, rimora-mcp and the QA scripts. Without this, `npm run
// meeting:worker` starts with an empty environment: `resolveKey()` returns null for every bot,
// the supervisor finalizes on its first plan, and the run commits a meeting with no turns.
process.env.DOTENV_CONFIG_QUIET ??= "true";
await import("dotenv/config");

const { processNextMeetingRun } = await import("@/features/meetings/infrastructure/worker");
const { expireStaleMeetingRuns, pruneTerminalMeetingRuns } = await import("@/features/meetings/infrastructure/runtime-store");
const { pruneApprovalChannelEvents } = await import("@/features/approvals/infrastructure/channel-events");
const { meetingWorkerBounds, readMeetingWorkerConfig } = await import("@/features/meetings/infrastructure/worker-config");
const { runMeetingWorkerSlot } = await import("@/features/meetings/infrastructure/worker-pool");
const { runMeetingPool } = await import("./pool");

const arg = process.argv[2] ?? "";
const log = (event: Record<string, unknown>) => process.stdout.write(`${JSON.stringify(event)}\n`);

if (arg === "--expire") {
  const expired = await expireStaleMeetingRuns();
  process.stdout.write(`${JSON.stringify({ expired })}\n`);
} else if (arg === "--prune") {
  const runs = await pruneTerminalMeetingRuns();
  const captures = await pruneApprovalChannelEvents();
  process.stdout.write(`${JSON.stringify({ runs, captures })}\n`);
} else if (arg === "--slot") {
  // One supervised pool slot. It owns a claim loop and exits on SIGINT/SIGTERM.
  const workerId = process.argv[3] ?? "meeting-worker-slot";
  const config = readMeetingWorkerConfig();
  const controller = new AbortController();
  const stop = (signal: string) => {
    log({ event: "meeting.worker.signal", workerId, signal });
    controller.abort();
  };
  process.once("SIGINT", () => stop("SIGINT"));
  process.once("SIGTERM", () => stop("SIGTERM"));
  await runMeetingWorkerSlot({ workerId, config, signal: controller.signal });
} else {
  const config = readMeetingWorkerConfig();
  const forceOnce = arg === "--once";
  const forcePool = arg === "--pool";
  // A positional argument keeps the old `meeting:worker <workerId>` one-shot behavior.
  const positionalId = arg && !arg.startsWith("--") ? arg : "";
  const oneShot = forceOnce || (!forcePool && (config.mode === "once" || positionalId !== ""));

  if (oneShot) {
    const workerId = positionalId || process.argv[3] || "meeting-worker";
    const result = await processNextMeetingRun(workerId, meetingWorkerBounds(config));
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (result.code === "failed") process.exitCode = 2;
  } else {
    await runMeetingPool(config);
  }
}

export {};
