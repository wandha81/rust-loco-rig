import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

/**
 * WP3 slice 3d project-write binding, end to end at the adapter boundary: the
 * `rimora.projects.update` AI tool no longer imports the projects writer from
 * `features/tooling`. It receives the writer through `context.services.projects`
 * (bound by the orchestrator composition root in production). Unbound contexts
 * fail closed; bound contexts write through the owning feature's operations.
 * Scratch SQLite DB migrated with the app's own migrations.
 */
const scratch = mkdtempSync(path.join(tmpdir(), "rimora-wp3-project-tool-"));
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db")}`;
process.env.TOOL_RIMORA_API_ENABLED = "1";
process.env.TOOL_DATABASE_ENABLED = "1";
delete process.env.TURSO_DATABASE_URL;
delete process.env.SDLC_PHASE_GATES_ENABLED;

const CTO = 9701;
const MEMBER = 9702;
const PROJECT = 9801;
const REPORT_SUMMARY = `WP3 phase report ${"x".repeat(600)}`;

let client;
let updateTool;
let createTaskTool;
let listProjectsTool;
let phasesTool;
let reportsTool;
let projectWrites;
let databaseOps;
let projectReads;

function context(services) {
  return {
    principal: { agentId: CTO, source: "system" },
    requestId: "11111111-2222-4333-8444-555555555556",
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
    sql: "INSERT INTO agents (id, name, title, tier, room, is_owner, rank, is_retired) VALUES (?, 'Staff Bot', 'Engineer', 'employee', 'employees', 0, 'staff', 0)",
    args: [MEMBER],
  });
  await client.execute({
    sql: "INSERT INTO projects (id, code, name, start_date, due_date, lead_id, priority_level, kind) VALUES (?, 'WP3-PJ', 'Project Tool Project', '2026-01-01', '2026-02-01', ?, 3, 'feature')",
    args: [PROJECT, CTO],
  });
  await client.execute({
    sql: "INSERT INTO project_members (project_id, agent_id) VALUES (?, ?), (?, ?)",
    args: [PROJECT, CTO, PROJECT, MEMBER],
  });
  await client.execute({
    sql: "INSERT INTO project_phases (project_id, phase, position, status, owner_id) VALUES (?, 'planning', 1, 'in_progress', ?), (?, 'analysis', 2, 'pending', ?)",
    args: [PROJECT, CTO, PROJECT, MEMBER],
  });
  await client.execute({
    sql: "INSERT INTO project_reports (project_id, phase, kind, summary, body, source, source_label, author_id) VALUES (?, 'planning', 'report', ?, 'Probe body', 'local', 'WP3 probe', ?)",
    args: [PROJECT, REPORT_SUMMARY, CTO],
  });

  const { TOOLS } = await import("@/ai/tools/registry");
  updateTool = TOOLS.find((tool) => tool.name === "rimora.projects.update");
  assert.ok(updateTool, "rimora.projects.update must be registered");
  createTaskTool = TOOLS.find((tool) => tool.name === "db.tasks.create");
  assert.ok(createTaskTool, "db.tasks.create must be registered");
  listProjectsTool = TOOLS.find((tool) => tool.name === "db.projects.list");
  assert.ok(listProjectsTool, "db.projects.list must be registered");
  phasesTool = TOOLS.find((tool) => tool.name === "rimora.projects.phases");
  assert.ok(phasesTool, "rimora.projects.phases must be registered");
  reportsTool = TOOLS.find((tool) => tool.name === "rimora.reports.list");
  assert.ok(reportsTool, "rimora.reports.list must be registered");
  projectWrites = await import("@/features/projects/infrastructure/rimora-project-writes");
  databaseOps = await import("@/features/projects/infrastructure/database-operations");
  projectReads = await import("@/features/projects/infrastructure/rimora-project-reads");
});

after(async () => {
  try { await client?.close?.(); } catch { /* already closed */ }
  rmSync(scratch, { recursive: true, force: true });
});

async function projectName() {
  const rows = await client.execute({
    sql: "SELECT name FROM projects WHERE id = ?",
    args: [PROJECT],
  });
  return rows.rows[0]?.name;
}

test("unbound execution context fails closed and writes nothing", async () => {
  await assert.rejects(
    () => updateTool.execute({ id: PROJECT, patch: { name: "Nope" } }, context(null)),
    (error) => error.name === "ToolExecutionError"
      && error.category === "internal"
      && /unavailable in this execution context/.test(error.message),
  );
  assert.equal(await projectName(), "Project Tool Project");
});

test("bound project services update through the owning feature's writer", async () => {
  // Same binding shape the orchestrator composition root installs.
  const services = { projects: { update: projectWrites.updateRimoraProject } };
  const result = await updateTool.execute(
    { id: PROJECT, patch: { name: "Renamed Via Tool" } },
    context(services),
  );
  assert.equal(result.id, PROJECT);
  assert.equal(result.code, "WP3-PJ");
  assert.equal(result.name, "Renamed Via Tool");
  assert.equal(await projectName(), "Renamed Via Tool");

  const activity = await client.execute({
    sql: "SELECT action FROM project_activity WHERE project_id = ? ORDER BY id DESC LIMIT 1",
    args: [PROJECT],
  });
  assert.equal(activity.rows[0]?.action, "updated");
});

test("unbound database context fails closed and creates nothing (WP3 slice 3e)", async () => {
  await assert.rejects(
    () => createTaskTool.execute({ projectId: PROJECT, title: "Nope Task", points: 1, assigneeId: null }, context(null)),
    (error) => error.name === "ToolExecutionError"
      && error.category === "internal"
      && /unavailable in this execution context/.test(error.message),
  );
  const rows = await client.execute({
    sql: "SELECT COUNT(*) AS n FROM tasks WHERE project_id = ?",
    args: [PROJECT],
  });
  assert.equal(Number(rows.rows[0]?.n), 0);
});

test("bound database services create tasks and list projects through the projects operations (WP3 slice 3e)", async () => {
  const services = {
    projects: {
      createTask: databaseOps.createDatabaseTask,
      listProjects: databaseOps.listDatabaseProjects,
    },
  };
  const task = await createTaskTool.execute(
    { projectId: PROJECT, title: "Via Tool Task", points: 3, assigneeId: null },
    context(services),
  );
  assert.equal(task.projectId, PROJECT);
  assert.equal(task.title, "Via Tool Task");
  assert.equal(task.status, "todo");

  const stored = await client.execute({
    sql: "SELECT title, status FROM tasks WHERE id = ?",
    args: [task.id],
  });
  assert.equal(stored.rows[0]?.title, "Via Tool Task");
  assert.equal(stored.rows[0]?.status, "todo");

  const projects = await listProjectsTool.execute(
    { status: "active", limit: 10, offset: 0 },
    context(services),
  );
  assert.ok(projects.some((entry) => entry.code === "WP3-PJ"));
});

test("unbound delivery-read contexts fail closed (WP3 slice 3m)", async () => {
  const isUnbound = (error) => error.name === "ToolExecutionError"
    && error.category === "internal"
    && /unavailable in this execution context/.test(error.message);
  await assert.rejects(() => phasesTool.execute({ projectId: PROJECT }, context(null)), isUnbound);
  await assert.rejects(
    () => reportsTool.execute({ projectId: PROJECT, limit: 10, offset: 0 }, context(null)),
    isUnbound,
  );
});

test("bound project services read phases and reports through the owning feature's reads (WP3 slice 3m)", async () => {
  const services = {
    projects: {
      readPhases: projectReads.readRimoraProjectPhases,
      listReports: projectReads.listRimoraProjectReports,
    },
  };

  const phases = await phasesTool.execute({ projectId: PROJECT }, context(services));
  assert.equal(phases.projectId, PROJECT);
  assert.equal(phases.leadId, CTO);
  assert.deepEqual([...phases.memberIds].sort((a, b) => a - b), [CTO, MEMBER]);
  assert.deepEqual(
    phases.phases.map(({ phase, position, status, ownerId }) => ({ phase, position, status, ownerId })),
    [
      { phase: "planning", position: 1, status: "in_progress", ownerId: CTO },
      { phase: "analysis", position: 2, status: "pending", ownerId: MEMBER },
    ],
  );

  const reports = await reportsTool.execute({ projectId: PROJECT, limit: 10, offset: 0 }, context(services));
  assert.equal(reports.length, 1);
  assert.equal(reports[0].kind, "report");
  assert.equal(reports[0].source, "local");
  assert.equal(reports[0].sourceLabel, "WP3 probe");
  assert.equal(reports[0].summary.length, 500);
  assert.ok(REPORT_SUMMARY.startsWith(reports[0].summary));
});
