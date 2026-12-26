import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

/**
 * WP3 slice 3i config-write binding, end to end at the adapter boundary: the
 * `rimora.config.*` AI tools no longer import the configuration operations
 * from `features/tooling`. They receive them through `context.services.config`
 * (bound by the orchestrator composition root in production). Unbound
 * contexts fail closed; bound contexts write through the owning feature's
 * operations. Scratch SQLite DB migrated with the app's own migrations.
 */
const scratch = mkdtempSync(path.join(tmpdir(), "rimora-wp3-config-tool-"));
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db")}`;
process.env.TOOL_RIMORA_API_ENABLED = "1";
delete process.env.TURSO_DATABASE_URL;

const CTO = 9301;

let client;
let updateTool;
let getTool;
let configOps;

function context(services) {
  return {
    principal: { agentId: CTO, source: "system" },
    requestId: "11111111-2222-4333-8444-555555555560",
    correlationId: "wp3-test",
    toolRoot: scratch,
    ...(services ? { services } : {}),
  };
}

before(async () => {
  const dbModule = await import("@/platform/db/client");
  client = dbModule.client;
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  const migrationsFolder = fileURLToPath(new URL("../../../../drizzle/", import.meta.url));
  await migrate(dbModule.db, { migrationsFolder });

  await client.execute({
    sql: "INSERT INTO agents (id, name, title, tier, room, is_owner, rank, is_retired) VALUES (?, 'Chief Bot', 'CTO', 'manager', 'office', 0, 'cto', 0)",
    args: [CTO],
  });

  const { TOOLS } = await import("@/ai/tools/registry");
  updateTool = TOOLS.find((tool) => tool.name === "rimora.config.update");
  assert.ok(updateTool, "rimora.config.update must be registered");
  getTool = TOOLS.find((tool) => tool.name === "rimora.config.get");
  assert.ok(getTool, "rimora.config.get must be registered");
  configOps = await import("@/features/workspace/infrastructure/rimora-config-operations");
});

after(async () => {
  try { await client?.close?.(); } catch { /* already closed */ }
  rmSync(scratch, { recursive: true, force: true });
});

test("unbound execution context fails closed and writes nothing", async () => {
  await assert.rejects(
    () => updateTool.execute({ maxProjectsPerStaff: 7 }, context(null)),
    (error) => error.name === "ToolExecutionError"
      && error.category === "internal"
      && /unavailable in this execution context/.test(error.message),
  );
  const rows = await client.execute({
    sql: "SELECT COUNT(*) AS n FROM assistant_settings WHERE key = 'project_policy'",
  });
  assert.equal(Number(rows.rows[0]?.n), 0);
});

test("bound config services read and update through the owning feature's operations", async () => {
  // Same binding shape the orchestrator composition root installs.
  const services = {
    config: {
      get: configOps.getRimoraConfig,
      update: configOps.updateRimoraConfig,
    },
  };

  const before = await getTool.execute({}, context(services));
  assert.equal(typeof before.masterPrompt, "string");
  assert.ok(before.masterPrompt.length > 0);
  assert.equal(typeof before.projectPolicy.maxProjectsPerStaff, "number");
  assert.ok(Array.isArray(before.departments));
  assert.equal(before.defaultUserAgent, "");
  assert.deepEqual(before.dressCodeDays, []);

  const result = await updateTool.execute({ maxProjectsPerStaff: 7 }, context(services));
  assert.deepEqual(result.updatedKeys, ["maxProjectsPerStaff"]);

  const rows = await client.execute({
    sql: "SELECT value FROM assistant_settings WHERE key = 'project_policy'",
  });
  assert.equal(rows.rows[0]?.value, JSON.stringify({ maxProjectsPerStaff: 7 }));

  const after = await getTool.execute({}, context(services));
  assert.equal(after.projectPolicy.maxProjectsPerStaff, 7);
});
