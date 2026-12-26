import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

/**
 * WP2 durable delivery mode + normalized active-code uniqueness, against a
 * scratch SQLite database migrated with the app's own migration files
 * (including the WP2 migration). DATABASE_URL is set before any app module
 * is imported (dynamic imports only).
 */
const scratch = mkdtempSync(path.join(tmpdir(), "rimora-wp2-projects-"));
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db")}`;
delete process.env.TURSO_DATABASE_URL;
delete process.env.SDLC_PHASE_GATES_ENABLED;

let client;

async function insertProject(code, { deliveryMode, archivedAt = null } = {}) {
  const inserted = await client.execute({
    sql: "INSERT INTO projects (code, name, start_date, due_date, delivery_mode, archived_at) VALUES (?, ?, '2026-01-01', '2026-02-01', ?, ?) RETURNING id",
    args: [code, `Project ${code}`, deliveryMode ?? "NEW", archivedAt],
  });
  return inserted.rows[0].id;
}

async function codeOf(id) {
  const rows = await client.execute({ sql: "SELECT code, delivery_mode, archived_at FROM projects WHERE id = ?", args: [id] });
  return rows.rows[0];
}

before(async () => {
  const dbModule = await import("@/platform/db/client");
  client = dbModule.client;
  // The app's own migrator so ensureSeed's internal migration pass sees the
  // journal and does not re-apply (same harness as the WP1 chat test).
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  const migrationsFolder = fileURLToPath(new URL("../../../../drizzle/", import.meta.url));
  await migrate(dbModule.db, { migrationsFolder });
});

after(async () => {
  try { await client?.close?.(); } catch { /* already closed */ }
  rmSync(scratch, { recursive: true, force: true });
});

test("delivery_mode persists the chosen lifecycle route and defaults to NEW", async () => {
  const bugfix = await insertProject("DLV-1", { deliveryMode: "BUG_FIX" });
  assert.equal((await codeOf(bugfix)).delivery_mode, "BUG_FIX");

  // Column default (rows that never named a mode, e.g. pre-WP2 backfill).
  const inserted = await client.execute({
    sql: "INSERT INTO projects (code, name, start_date, due_date) VALUES ('DLV-2', 'Defaulted', '2026-01-01', '2026-02-01') RETURNING id",
  });
  assert.equal((await codeOf(inserted.rows[0].id)).delivery_mode, "NEW");
});

test("a second active project with the same code (any case) is rejected by the database", async () => {
  await insertProject("DUPE-1");
  await assert.rejects(
    () => insertProject("dupe-1"),
    /UNIQUE|projects_active_code_idx/i,
  );
});

test("an archived project may share its code with an active one", async () => {
  const active = await insertProject("SHARED-1");
  const archived = await insertProject("shared-1", { archivedAt: Date.now() });
  assert.ok(active !== archived);
  assert.equal((await codeOf(archived)).code, "shared-1");
});

test("restoring over an active code is rejected by the database backstop", async () => {
  await insertProject("CLASH-1");
  const archived = await insertProject("clash-1", { archivedAt: Date.now() });
  await assert.rejects(
    () => client.execute({ sql: "UPDATE projects SET archived_at = NULL WHERE id = ?", args: [archived] }),
    /UNIQUE|projects_active_code_idx/i,
  );
  // The refused restore changed nothing.
  assert.ok((await codeOf(archived)).archived_at !== null);
});
