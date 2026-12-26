import { processNextProjectDelegation } from "@/features/delegation/infrastructure/project-delegation";
import { runWatchLoop, workerPollMs } from "./runner";

const args = process.argv.slice(2);
const watch = args.includes("--watch");
const positional = args.find((arg) => !arg.startsWith("--"));
const workerId = positional ?? "project-delegation-worker";
const pollMs = workerPollMs("PROJECT_DELEGATION_WORKER_POLL_MS");

if (!watch) {
  const result = await processNextProjectDelegation(workerId);
  process.stdout.write(`${JSON.stringify({ workerId, ...result })}\n`);
  if (result.code === "validation") process.exitCode = 2;
} else {
  await runWatchLoop({
    workerId,
    pollMs,
    eventPrefix: "project_delegation.worker",
    processNext: processNextProjectDelegation,
  });
}
