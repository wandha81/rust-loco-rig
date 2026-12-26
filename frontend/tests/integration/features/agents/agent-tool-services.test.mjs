import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

/**
 * WP3 slice 3h agent-write binding, end to end at the adapter boundary: the
 * `rimora.agents.*` AI tools no longer import the roster operations from
 * `features/tooling`. They receive them through `context.services.agents`
 * (bound by the orchestrator composition root in production). Unbound
 * contexts fail closed; bound contexts write through the owning feature's
 * operations. Scratch SQLite DB migrated with the app's own migrations.
 */
const scratch = mkdtempSync(path.join(tmpdir(), "rimora-wp3-agent-tool-"));
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db")}`;
process.env.TOOL_RIMORA_API_ENABLED = "1";
delete process.env.TURSO_DATABASE_URL;

const CTO = 9201;

let client;
let createTool;
let listTool;
let agentOps;

function context(services) {
  return {
    principal: { agentId: CTO, source: "system" },
    requestId: "11111111-2222-4333-8444-555555555559",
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
  await client.execute({
    sql: "INSERT INTO departments (name, required_bots) VALUES ('Engineering', 5)",
    args: [],
  });

  const { TOOLS } = await import("@/ai/tools/registry");
  createTool = TOOLS.find((tool) => tool.name === "rimora.agents.create");
  assert.ok(createTool, "rimora.agents.create must be registered");
  listTool = TOOLS.find((tool) => tool.name === "rimora.agents.list");
  assert.ok(listTool, "rimora.agents.list must be registered");
  agentOps = await import("@/features/agents/infrastructure/rimora-agent-operations");
});

after(async () => {
  try { await client?.close?.(); } catch { /* already closed */ }
  rmSync(scratch, { recursive: true, force: true });
});

const CREATE_ARGS = {
  name: "Tool Bot",
  title: "Tester",
  department: "Engineering",
  tier: "employee",
};

test("unbound execution context fails closed and writes nothing", async () => {
  await assert.rejects(
    () => createTool.execute(CREATE_ARGS, context(null)),
    (error) => error.name === "ToolExecutionError"
      && error.category === "internal"
      && /unavailable in this execution context/.test(error.message),
  );
  const rows = await client.execute({ sql: "SELECT COUNT(*) AS n FROM agents" });
  assert.equal(Number(rows.rows[0]?.n), 1);
});

test("bound agent services create and list through the owning feature's operations", async () => {
  // Same binding shape the orchestrator composition root installs.
  const services = {
    agents: {
      create: agentOps.createRimoraAgent,
      list: agentOps.listRimoraAgents,
    },
  };
  const created = await createTool.execute(CREATE_ARGS, context(services));
  assert.equal(created.name, "Tool Bot");
  assert.equal(created.rank, "staff");
  assert.equal(typeof created.room, "string");

  const stored = await client.execute({
    sql: "SELECT name, department, tier, rank FROM agents WHERE id = ?",
    args: [created.id],
  });
  assert.equal(stored.rows[0]?.name, "Tool Bot");
  assert.equal(stored.rows[0]?.department, "Engineering");
  assert.equal(stored.rows[0]?.tier, "employee");
  assert.equal(stored.rows[0]?.rank, "staff");

  const listed = await listTool.execute({ limit: 10, offset: 0 }, context(services));
  const entry = listed.find((agent) => agent.id === created.id);
  assert.ok(entry, "created bot appears in the bound list read");
  assert.deepEqual(entry.skillIds, []);
});
