import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

/**
 * WP3 slice 3l visitor-write binding, end to end at the adapter boundary:
 * the `rimora.visitors.*` AI tools no longer import the visitor operations
 * from `features/tooling`. They receive them through
 * `context.services.visitors` (bound by the orchestrator composition root
 * in production). Unbound contexts fail closed; bound contexts write
 * through the owning feature's operations, defaulting the host to the
 * requesting bot. Scratch SQLite DB migrated with the app's own migrations.
 */
const scratch = mkdtempSync(path.join(tmpdir(), "rimora-wp3-visitor-tool-"));
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db")}`;
process.env.TOOL_RIMORA_API_ENABLED = "1";
delete process.env.TURSO_DATABASE_URL;

const HOST = 9801;

let client;
let listTool;
let manageTool;
let visitorOps;

function context(services) {
  return {
    principal: { agentId: HOST, source: "system" },
    requestId: "11111111-2222-4333-8444-555555555564",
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
    sql: "INSERT INTO agents (id, name, title, tier, room, is_owner, rank, is_retired) VALUES (?, 'Front Desk Bot', 'Manager', 'manager', 'office', 0, 'manager', 0)",
    args: [HOST],
  });

  const { TOOLS } = await import("@/ai/tools/registry");
  listTool = TOOLS.find((tool) => tool.name === "rimora.visitors.list");
  assert.ok(listTool, "rimora.visitors.list must be registered");
  manageTool = TOOLS.find((tool) => tool.name === "rimora.visitors.manage");
  assert.ok(manageTool, "rimora.visitors.manage must be registered");
  visitorOps = await import("@/features/workspace/infrastructure/rimora-visitor-operations");
});

after(async () => {
  try { await client?.close?.(); } catch { /* already closed */ }
  rmSync(scratch, { recursive: true, force: true });
});

const CHECK_IN_ARGS = {
  action: "check_in",
  fullName: "Ada Visitor",
  company: "Probe Co",
  purpose: "Vendor or maintenance",
  hostId: null,
};

test("unbound execution context fails closed and writes nothing", async () => {
  await assert.rejects(
    () => manageTool.execute(CHECK_IN_ARGS, context(null)),
    (error) => error.name === "ToolExecutionError"
      && error.category === "internal"
      && /unavailable in this execution context/.test(error.message),
  );
  const rows = await client.execute({ sql: "SELECT COUNT(*) AS n FROM visitors" });
  assert.equal(Number(rows.rows[0]?.n), 0);
});

test("bound visitor services check in, list, and check out through the owning feature", async () => {
  // Same binding shape the orchestrator composition root installs.
  const services = {
    visitors: {
      list: visitorOps.listRimoraVisitors,
      manage: visitorOps.manageRimoraVisitor,
    },
  };

  const checkedIn = await manageTool.execute(CHECK_IN_ARGS, context(services));
  assert.equal(checkedIn.action, "check_in");
  assert.match(checkedIn.badgeCode, /^V-\d{6}$/);

  const stored = await client.execute({
    sql: "SELECT host_id, checked_out_at FROM visitors WHERE id = ?",
    args: [checkedIn.id],
  });
  assert.equal(Number(stored.rows[0]?.host_id), HOST);
  assert.equal(stored.rows[0]?.checked_out_at, null);

  const active = await listTool.execute({ activeOnly: true, limit: 10 }, context(services));
  const entry = active.find((visitor) => visitor.id === checkedIn.id);
  assert.ok(entry, "checked-in visitor appears in the bound active list");
  assert.equal(entry.fullName, "Ada Visitor");
  assert.equal(entry.badgeCode, checkedIn.badgeCode);

  const checkedOut = await manageTool.execute({ action: "check_out", id: checkedIn.id }, context(services));
  assert.deepEqual(checkedOut, { id: checkedIn.id, action: "check_out" });

  const after = await client.execute({
    sql: "SELECT checked_out_at FROM visitors WHERE id = ?",
    args: [checkedIn.id],
  });
  assert.ok(after.rows[0]?.checked_out_at !== null);
});
