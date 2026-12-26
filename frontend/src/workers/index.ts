import { fileURLToPath } from "node:url";
import { createWorkerSupervisor, type WorkerSupervisorLog } from "./supervisor";

/**
 * One supervisor process for all durable workers. Lifecycle, restart backoff and shutdown live in
 * `./supervisor.ts`, which has tests; this file only declares the workers and wires signals.
 */

const log: WorkerSupervisorLog = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
const resolveEntrypoint = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

const WORKERS = [
  { name: "meeting", script: resolveEntrypoint("./meetings/worker.ts"), args: ["--pool"] },
  { name: "sdlc", script: resolveEntrypoint("./delegation/sdlc-worker.ts"), args: ["--watch"] },
  { name: "project-delegation", script: resolveEntrypoint("./delegation/worker.ts"), args: ["--watch"] },
];

const supervisor = createWorkerSupervisor({ workers: WORKERS, log });

process.once("SIGINT", () => supervisor.shutdown("SIGINT"));
process.once("SIGTERM", () => supervisor.shutdown("SIGTERM"));

supervisor.start();
await supervisor.drained;
log({ event: "workers.stop" });
