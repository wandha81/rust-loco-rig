import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

/**
 * N3.2 — employee mutation limits are durable: each window is a row in SQLite, so the count
 * survives a process restart and is shared by every process on the same database. Scratch DB,
 * migrated with the app's own migrations.
 */
const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
const scratch = mkdtempSync(path.join(tmpdir(), "rimora-n3-2-limits-"));
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db")}`;
delete process.env.TURSO_DATABASE_URL;

let client;
let takeRateLimitSlot;
let rateLimitKey;

before(async () => {
  const dbModule = await import("@/platform/db/client");
  client = dbModule.client;
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  await migrate(dbModule.db, { migrationsFolder: fileURLToPath(new URL("../../../../drizzle/", import.meta.url)) });
  ({ takeRateLimitSlot, rateLimitKey } = await import("@/features/identity"));
});

after(() => {
  rmSync(scratch, { recursive: true, force: true });
});

test("the limit is enforced from the database: the first N calls pass, call N+1 is refused", async () => {
  const key = rateLimitKey("employee-fallback", "account-7");
  const results = [];
  for (let i = 0; i < 31; i += 1) {
    results.push((await takeRateLimitSlot({ scope: "employee-fallback", identity: "account-7", limit: 30, windowMs: 60_000, now: 1_000_000 })).allowed);
  }
  assert.equal(results.slice(0, 30).every(Boolean), true);
  assert.equal(results[30], false);
  const [row] = (await client.execute({ sql: "SELECT count FROM rate_limit_buckets WHERE key_hash = ?", args: [key] })).rows;
  assert.ok(row, "the window must be persisted as a SQLite row");
  assert.equal(Number(row.count), 31);
});

test("the persisted window survives a real restart (a separate process reads the same database)", () => {
  const probe = fileURLToPath(new URL("./restart-probe.fixture.mjs", import.meta.url));
  const output = execFileSync(
    process.execPath,
    ["--conditions=react-server", "--import", "./scripts/register-app-loader.mjs", probe],
    { cwd: repoRoot, env: { ...process.env, PROBE_NOW: "1000100" }, encoding: "utf8" },
  );
  const result = JSON.parse(output);
  assert.equal(result.allowed, false, "the exhausted window must still refuse in a fresh process");
});

test("windows are independent per scope and per account", async () => {
  const other = await takeRateLimitSlot({ scope: "employee-fallback", identity: "account-8", limit: 30, windowMs: 60_000, now: 1_000_000 });
  assert.equal(other.allowed, true);
  const otherScope = await takeRateLimitSlot({ scope: "employee-swarm", identity: "account-7", limit: 12, windowMs: 60_000, now: 1_000_000 });
  assert.equal(otherScope.allowed, true);
});

test("the window resets after its duration", async () => {
  const reset = await takeRateLimitSlot({ scope: "employee-fallback", identity: "account-7", limit: 30, windowMs: 60_000, now: 1_000_000 + 60_001 });
  assert.equal(reset.allowed, true);
});
