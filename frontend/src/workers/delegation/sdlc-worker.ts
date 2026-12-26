import {
  processNextDurablePhaseReview,
  reconcileDurablePhaseReviews,
} from "@/features/delegation/server/report-actions";
import { runWatchLoop, workerPollMs } from "./runner";

const args = process.argv.slice(2);
const reconcile = args.includes("--reconcile");
const watch = args.includes("--watch");
const workerId = args.find((arg) => !arg.startsWith("--")) ?? "node-worker";
const pollMs = workerPollMs("SDLC_DEEPAGENT_WORKER_POLL_MS");

if (reconcile) {
  const result = await reconcileDurablePhaseReviews();
  process.stdout.write(`${JSON.stringify({ reconciled: result !== null, result })}\n`);
} else if (watch) {
  await runWatchLoop({
    workerId,
    pollMs,
    eventPrefix: "sdlc.worker",
    processNext: processNextDurablePhaseReview,
  });
} else {
  const result = await processNextDurablePhaseReview(workerId);
  process.stdout.write(`${JSON.stringify(result)}\n`);
  if (result.code === "validation") process.exitCode = 2;
}
