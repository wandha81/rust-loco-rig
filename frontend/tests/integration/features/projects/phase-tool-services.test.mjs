import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

/**
 * WP3 phase-write binding, end to end at the adapter boundary: the
 * `db.phases.update` AI tool no longer imports the projects writer. It
 * receives the writer through `context.services` (bound by the orchestrator
 * composition root in production). Unbound contexts fail closed; bound
 * contexts write through the owning feature's transactional writer.
 * Scratch SQLite DB migrated with the app's own migrations.
 */
const scratch = mkdtempSync(path.join(tmpdir(), "rimora-wp3-phase-tool-"));
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db")}`;
process.env.TOOL_DATABASE_ENABLED = "1";
delete process.env.TURSO_DATABASE_URL;
delete process.env.SDLC_PHASE_GATES_ENABLED;

const LEAD = 9501;
const PROJECT = 9601;

let client;
let phaseTool;
let phaseService;

function context(services) {
  return {
    principal: { agentId: LEAD, source: "system" },
    requestId: "11111111-2222-4333-8444-555555555555",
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

  const now = Date.now();
  await client.execute({
    sql: "INSERT INTO agents (id, name, title, tier, room, is_owner, rank, is_retired) VALUES (?, 'Lead Bot', 'Manager', 'manager', 'office', 0, 'manager', 0)",
    args: [LEAD],
  });
  await client.execute({
    sql: "INSERT INTO projects (id, code, name, start_date, due_date, lead_id) VALUES (?, 'WP3-PH', 'Phase Tool Project', '2026-01-01', '2026-02-01', ?)",
    args: [PROJECT, LEAD],
  });
  for (const [phase, position, status, startedAt] of [
    ["planning", 1, "in_progress", now],
    ["analysis", 2, "pending", null],
  ]) {
    await client.execute({
      sql: "INSERT INTO project_phases (project_id, phase, position, status, owner_id, started_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      args: [PROJECT, phase, position, status, LEAD, startedAt, now],
    });
  }

  const { TOOLS } = await import("@/ai/tools/registry");
  phaseTool = TOOLS.find((tool) => tool.name === "db.phases.update");
  assert.ok(phaseTool, "db.phases.update must be registered");
  phaseService = await import("@/features/projects/infrastructure/phase-service");
});

after(async () => {
  try { await client?.close?.(); } catch { /* already closed */ }
  rmSync(scratch, { recursive: true, force: true });
});

async function phaseStatus(phase) {
  const rows = await client.execute({
    sql: "SELECT status FROM project_phases WHERE project_id = ? AND phase = ?",
    args: [PROJECT, phase],
  });
  return rows.rows[0]?.status;
}

test("unbound execution context fails closed and writes nothing", async () => {
  await assert.rejects(
    () => phaseTool.execute({ projectId: PROJECT, phase: "planning", status: "completed" }, context(null)),
    (error) => error.name === "ToolExecutionError"
      && error.category === "internal"
      && /unavailable in this execution context/.test(error.message),
  );
  assert.equal(await phaseStatus("planning"), "in_progress");
});

test("bound phase service completes the phase through the projects writer", async () => {
  // Same binding shape the orchestrator composition root installs.
  const services = {
    writePhase: (input) => phaseService.writeProjectPhaseStatus({
      projectId: input.projectId,
      phase: input.phase,
      status: input.status,
      actorId: input.actorId,
      actorName: input.actorName,
      gate: input.gate,
    }),
  };
  const result = await phaseTool.execute(
    { projectId: PROJECT, phase: "planning", status: "completed" },
    context(services),
  );
  assert.equal(result.status, "completed");
  assert.equal(result.projectId, PROJECT);
  assert.equal(await phaseStatus("planning"), "completed");
  // Next-phase auto-start still applies through the bound writer.
  assert.equal(await phaseStatus("analysis"), "in_progress");
});
