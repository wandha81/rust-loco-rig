import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

/**
 * WP2 legacy (gates-off) phase-status write hardening: the project/phase
 * reads, guarded write, next-phase auto-start, and activity rows now share
 * one IMMEDIATE transaction with compare-and-swap phase updates. Behaviour
 * is unchanged for sequential writers; archived projects stay refused.
 * Scratch SQLite DB migrated with the app's own migrations; the phase-gates
 * flag is unset so the legacy path under test is exercised.
 */
const scratch = mkdtempSync(path.join(tmpdir(), "rimora-wp2-phases-"));
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db")}`;
delete process.env.TURSO_DATABASE_URL;
delete process.env.SDLC_PHASE_GATES_ENABLED;

const LEAD = 9301;
const PROJECT = 9401;
const ARCHIVED_PROJECT = 9402;

let client;
let writeProjectPhaseStatus;

async function insertProject(id, { archivedAt = null } = {}) {
  await client.execute({
    sql: "INSERT INTO projects (id, code, name, start_date, due_date, lead_id, archived_at) VALUES (?, ?, ?, '2026-01-01', '2026-02-01', ?, ?)",
    args: [id, `PH-${id}`, `Project ${id}`, LEAD, archivedAt],
  });
}

async function insertPhase(projectId, phase, position, status, { startedAt = null } = {}) {
  const now = Date.now();
  await client.execute({
    sql: "INSERT INTO project_phases (project_id, phase, position, status, owner_id, started_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    args: [projectId, phase, position, status, LEAD, startedAt, now],
  });
}

async function phaseRow(projectId, phase) {
  const rows = await client.execute({
    sql: "SELECT status, started_at, completed_at FROM project_phases WHERE project_id = ? AND phase = ?",
    args: [projectId, phase],
  });
  return rows.rows[0] ?? null;
}

async function activityDetails(projectId, action) {
  const rows = await client.execute({
    sql: "SELECT detail FROM project_activity WHERE project_id = ? AND action = ? ORDER BY id",
    args: [projectId, action],
  });
  return rows.rows.map((row) => row.detail);
}

before(async () => {
  const dbModule = await import("@/platform/db/client");
  client = dbModule.client;
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  const migrationsFolder = fileURLToPath(new URL("../../../../drizzle/", import.meta.url));
  await migrate(dbModule.db, { migrationsFolder });

  await client.execute({
    sql: "INSERT INTO agents (id, name, title, tier, room, is_owner) VALUES (?, 'Lead Bot', 'Manager', 'manager', 'office', 0)",
    args: [LEAD],
  });
  await insertProject(PROJECT);
  await insertPhase(PROJECT, "planning", 1, "in_progress", { startedAt: Date.now() });
  await insertPhase(PROJECT, "analysis", 2, "pending");
  await insertProject(ARCHIVED_PROJECT, { archivedAt: Date.now() });
  await insertPhase(ARCHIVED_PROJECT, "planning", 1, "in_progress");

  ({ writeProjectPhaseStatus } = await import("@/features/projects/infrastructure/phase-service"));
});

after(async () => {
  try { await client?.close?.(); } catch { /* already closed */ }
  rmSync(scratch, { recursive: true, force: true });
});

test("completing a phase writes it, auto-starts the next, and logs both", async () => {
  const written = await writeProjectPhaseStatus({
    projectId: PROJECT, phase: "planning", status: "completed", actorId: LEAD, actorName: "Lead Bot",
  });
  assert.equal(written.status, "completed");
  assert.ok(written.completedAt);

  assert.equal((await phaseRow(PROJECT, "planning")).status, "completed");
  const analysis = await phaseRow(PROJECT, "analysis");
  assert.equal(analysis.status, "in_progress");
  assert.ok(analysis.started_at !== null);

  const details = await activityDetails(PROJECT, "phase_status");
  assert.equal(details.length, 2);
  assert.match(details[0], /Planning moved to completed\./);
  assert.match(details[1], /Analysis started\./);
});

test("re-completing an existing phase keeps its original timestamps", async () => {
  const beforeRow = await phaseRow(PROJECT, "planning");
  const written = await writeProjectPhaseStatus({
    projectId: PROJECT, phase: "planning", status: "completed", actorId: LEAD, actorName: "Lead Bot",
  });
  const afterRow = await phaseRow(PROJECT, "planning");
  assert.equal(written.status, "completed");
  assert.equal(afterRow.status, "completed");
  assert.equal(Number(afterRow.started_at), Number(beforeRow.started_at));
  assert.equal(Number(afterRow.completed_at), Number(beforeRow.completed_at));
});

test("moving back to pending clears the phase timestamps", async () => {
  await writeProjectPhaseStatus({
    projectId: PROJECT, phase: "analysis", status: "pending", actorId: LEAD, actorName: "Lead Bot",
  });
  const analysis = await phaseRow(PROJECT, "analysis");
  assert.equal(analysis.status, "pending");
  assert.equal(analysis.started_at, null);
  assert.equal(analysis.completed_at, null);
});

test("archived projects refuse phase writes inside the transaction", async () => {
  await assert.rejects(
    () => writeProjectPhaseStatus({
      projectId: ARCHIVED_PROJECT, phase: "planning", status: "completed", actorId: LEAD, actorName: "Lead Bot",
    }),
    /Restore the project before updating its status\./,
  );
  assert.equal((await phaseRow(ARCHIVED_PROJECT, "planning")).status, "in_progress");
  assert.deepEqual(await activityDetails(ARCHIVED_PROJECT, "phase_status"), []);
});

test("unknown project, phase or status is refused before any write", async () => {
  await assert.rejects(
    () => writeProjectPhaseStatus({
      projectId: PROJECT, phase: "nope", status: "completed", actorId: LEAD, actorName: "Lead Bot",
    }),
    /Unknown project, phase or status\./,
  );
  await assert.rejects(
    () => writeProjectPhaseStatus({
      projectId: 999999, phase: "planning", status: "completed", actorId: LEAD, actorName: "Lead Bot",
    }),
    /That project no longer exists\./,
  );
});
