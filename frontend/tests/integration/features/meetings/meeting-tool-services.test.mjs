import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

/**
 * WP3 slice 3k meeting-write binding, end to end at the adapter boundary: the
 * `rimora.meetings.*` AI tools no longer import the meeting operations from
 * `features/tooling`. They receive them through `context.services.meetings`
 * (bound by the orchestrator composition root in production). Unbound
 * contexts fail closed; bound contexts write through the owning feature's
 * operations (hierarchy invite rules included). Scratch SQLite DB migrated
 * with the app's own migrations.
 */
const scratch = mkdtempSync(path.join(tmpdir(), "rimora-wp3-meeting-tool-"));
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db")}`;
process.env.TOOL_RIMORA_API_ENABLED = "1";
delete process.env.TURSO_DATABASE_URL;

const CTO = 9601;
const STAFF = 9602;

let client;
let conveneTool;
let listTool;
let meetingOps;

function context(services) {
  return {
    principal: { agentId: CTO, source: "system" },
    requestId: "11111111-2222-4333-8444-555555555562",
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
    sql: "INSERT INTO agents (id, name, title, tier, room, department, is_owner, rank, is_retired) VALUES (?, 'Chief Bot', 'CTO', 'manager', 'csuite', 'Engineering', 0, 'cto', 0)",
    args: [CTO],
  });
  await client.execute({
    sql: "INSERT INTO agents (id, name, title, tier, room, department, is_owner, rank, is_retired) VALUES (?, 'Staff Bot', 'Engineer', 'employee', 'employees', 'Engineering', 0, 'staff', 0)",
    args: [STAFF],
  });

  const { TOOLS } = await import("@/ai/tools/registry");
  conveneTool = TOOLS.find((tool) => tool.name === "rimora.meetings.convene");
  assert.ok(conveneTool, "rimora.meetings.convene must be registered");
  listTool = TOOLS.find((tool) => tool.name === "rimora.meetings.list");
  assert.ok(listTool, "rimora.meetings.list must be registered");
  meetingOps = await import("@/features/meetings/infrastructure/rimora-meetings-operations");
});

after(async () => {
  try { await client?.close?.(); } catch { /* already closed */ }
  rmSync(scratch, { recursive: true, force: true });
});

const CONVENE_ARGS = {
  kind: "discussion",
  inviteeIds: [STAFF],
  agenda: "Quarterly planning sync for the engineering team",
};

test("unbound execution context fails closed and writes nothing", async () => {
  await assert.rejects(
    () => conveneTool.execute(CONVENE_ARGS, context(null)),
    (error) => error.name === "ToolExecutionError"
      && error.category === "internal"
      && /unavailable in this execution context/.test(error.message),
  );
  const rows = await client.execute({ sql: "SELECT COUNT(*) AS n FROM meetings" });
  assert.equal(Number(rows.rows[0]?.n), 0);
});

test("bound meeting services convene and list through the owning feature's operations", async () => {
  // Same binding shape the orchestrator composition root installs.
  const services = {
    meetings: {
      convene: meetingOps.conveneRimoraMeeting,
      list: meetingOps.listRimoraMeetings,
    },
  };
  const convened = await conveneTool.execute(CONVENE_ARGS, context(services));
  assert.equal(convened.kind, "discussion");
  assert.ok(convened.participantIds.includes(CTO));
  assert.ok(convened.participantIds.includes(STAFF));
  assert.equal(typeof convened.topic, "string");

  const stored = await client.execute({
    sql: "SELECT kind, caller_id, source FROM meetings WHERE id = ?",
    args: [convened.id],
  });
  assert.equal(stored.rows[0]?.kind, "discussion");
  assert.equal(Number(stored.rows[0]?.caller_id), CTO);
  assert.equal(stored.rows[0]?.source, "local");

  const listed = await listTool.execute({ limit: 10, offset: 0 }, context(services));
  const entry = listed.find((meeting) => meeting.id === convened.id);
  assert.ok(entry, "convened meeting appears in the bound list read");
  assert.equal(entry.callerId, CTO);
});
