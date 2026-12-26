import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

/**
 * WP5 packaging contract: the durable worker composition roots live in `src/workers`, the
 * package scripts run them through the app loader, the production image ships them with the
 * src copy, and Compose defines a profile-gated workers service on the shared DB volume.
 * The retired `scripts/workers*.mjs` / `scripts/*-worker.mjs` entrypoints must not return.
 */
const read = (relative) => readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");
const exists = (relative) => existsSync(new URL(`../../${relative}`, import.meta.url));

test("WP5: worker package scripts run the src/workers entrypoints through the app loader", () => {
  const pkg = JSON.parse(read("package.json"));
  const expected = {
    workers: "src/workers/index.ts",
    "meeting:worker": "src/workers/meetings/worker.ts",
    "meeting:worker:once": "src/workers/meetings/worker.ts",
    "meeting:worker:expire": "src/workers/meetings/worker.ts",
    "meeting:worker:prune": "src/workers/meetings/worker.ts",
    "project:delegation-worker": "src/workers/delegation/worker.ts",
    "project:delegation-worker:watch": "src/workers/delegation/worker.ts",
    "sdlc:deepagent-worker": "src/workers/delegation/sdlc-worker.ts",
  };
  for (const [name, entrypoint] of Object.entries(expected)) {
    const command = pkg.scripts[name];
    assert.ok(command, `${name} script must exist`);
    assert.ok(command.includes(entrypoint), `${name} must run ${entrypoint}: ${command}`);
    assert.ok(exists(entrypoint), `${entrypoint} must exist`);
    assert.ok(
      command.includes("--import ./scripts/register-app-loader.mjs"),
      `${name} must load through the app loader`,
    );
  }
  for (const legacy of [
    "scripts/workers.mjs",
    "scripts/workers-supervisor.mjs",
    "scripts/meeting-worker.mjs",
    "scripts/project-delegation-worker.mjs",
    "scripts/sdlc-deepagent-worker.mjs",
  ]) {
    assert.ok(!exists(legacy), `${legacy} must stay retired; the composition lives in src/workers`);
  }
});

test("WP5: the combined composition declares every durable worker entrypoint", () => {
  const index = read("src/workers/index.ts");
  for (const entrypoint of ["./meetings/worker.ts", "./delegation/worker.ts", "./delegation/sdlc-worker.ts"]) {
    assert.ok(index.includes(entrypoint), `combined composition must declare ${entrypoint}`);
  }
  assert.ok(index.includes('args: ["--pool"]'), "the meeting worker must start in pool mode under the supervisor");
  assert.ok(index.includes('args: ["--watch"]'), "the delegation workers must start in watch mode under the supervisor");
});

test("WP5: the production image ships the workers with the src copy and the loader", () => {
  const dockerfile = read("Dockerfile");
  assert.ok(dockerfile.includes("/app/src ./src"), "the image must copy the src tree (workers included)");
  assert.ok(dockerfile.includes("/app/scripts/register-app-loader.mjs"), "the image must copy the app loader");
  assert.ok(dockerfile.includes("/app/scripts/rimora-mcp-loader.mjs"), "the image must copy the TypeScript loader hook");
  for (const legacy of ["workers.mjs", "workers-supervisor.mjs", "meeting-worker.mjs", "sdlc-deepagent-worker.mjs"]) {
    assert.ok(!dockerfile.includes(legacy), `the image must not reference the retired ${legacy}`);
  }
});

test("WP5: compose defines a profile-gated workers service on the shared database volume", () => {
  const compose = read("compose.yaml");
  assert.ok(compose.includes("workers:"), "compose must define the workers service");
  assert.ok(compose.includes('command: ["npm", "run", "workers"]'), "the workers service must run the combined composition");
  assert.ok(compose.includes('profiles: ["workers"]'), "the workers service must stay profile-gated");
  assert.ok(compose.includes("rimora-db:/data"), "the workers service must share the app database volume");
});
