#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const dataRoot = await mkdtemp(path.join(tmpdir(), "rimora-e2e-"));
const databaseUrl = `file:${path.join(dataRoot, "browser.db")}`;

const appEnv = {
  ...process.env,
  DATABASE_URL: databaseUrl,
  // The DB client and drizzle-kit prefer these aliases when present; pin them to this run's file.
  TURSO_DATABASE_URL: databaseUrl,
  TURSO_AUTH_TOKEN: "",
  DATABASE_AUTH_TOKEN: "",
  AUTH_DISABLED: "false",
};
// The operator bootstrap below runs in this process, so it must open the scratch database as well.
Object.assign(process.env, appEnv);

function fail(message) {
  console.error(`[e2e-db] ${message}`);
  process.exitCode = 1;
}

try {
  const migrationEnv = { ...appEnv };
  // drizzle-kit treats an explicitly empty Turso auth token as missing required config.
  // Remove remote aliases only for the local migration command; the app gets its local URL above.
  delete migrationEnv.TURSO_DATABASE_URL;
  delete migrationEnv.TURSO_AUTH_TOKEN;
  delete migrationEnv.DATABASE_AUTH_TOKEN;
  const migrated = spawnSync("npm", ["run", "db:migrate"], {
    cwd: repositoryRoot,
    env: migrationEnv,
    stdio: "inherit",
  });
  if (migrated.status !== 0) throw new Error("scratch migration failed");

  // Bootstrap the same operator account used by integration tests, then make its first sign-in
  // permanent so authenticated route journeys test staff navigation rather than password setup.
  const { ensureWorkspaceLogin } = await import("@/features/identity");
  const status = await ensureWorkspaceLogin();
  if (!status.ok) throw new Error("scratch operator bootstrap failed");
  const { db } = await import("@/platform/db/client");
  const { authUsers } = await import("@/platform/db/schema/index");
  const { eq } = await import("drizzle-orm");
  await db.update(authUsers).set({ mustChangePassword: false }).where(eq(authUsers.username, "operator"));

  const server = spawn("npm", ["run", "start", "--", "--hostname", "0.0.0.0", "--port", "3100"], {
    cwd: repositoryRoot,
    env: appEnv,
    stdio: "inherit",
  });
  const terminate = (signal) => server.kill(signal);
  process.on("SIGINT", terminate);
  process.on("SIGTERM", terminate);
  const result = await new Promise((resolve) => {
    server.once("error", (error) => resolve({ error }));
    server.once("exit", (code, signal) => resolve({ code, signal }));
  });
  if (result.error) throw result.error;
  if (result.code !== 0 && result.signal !== "SIGTERM" && result.signal !== "SIGINT") {
    fail(`app server exited with ${result.signal ?? result.code}`);
  }
} catch (error) {
  fail(error instanceof Error ? error.message : "scratch setup failed");
} finally {
  await rm(dataRoot, { recursive: true, force: true });
}
