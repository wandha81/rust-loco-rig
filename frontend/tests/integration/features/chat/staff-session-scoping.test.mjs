import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

/**
 * Repository-level cross-principal scoping for staff chat sessions, against a
 * scratch SQLite database migrated with the app's own migration files.
 * DATABASE_URL is set before any app module is imported (dynamic imports only).
 */
const scratch = mkdtempSync(path.join(tmpdir(), "rimora-wp1-chat-"));
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db")}`;
delete process.env.TURSO_DATABASE_URL;

const OWNER_A = 9101;
const OWNER_B = 9102;
const BOT = 9201;
const EMPLOYEE_ACCOUNT = 9103;
const KEY_A = "staff-owner-a-1";
const KEY_B = "staff-owner-b-1";
const KEY_EMP = "emp-session-0001";
const KEY_DEMO = "staff-nullown-1";

let repo;
let client;

async function insertFixture() {
  const now = Date.now();
  for (const [id, name, title, tier, room, isOwner] of [
    [OWNER_A, "Owner A", "CEO", "c_level", "office", 1],
    [OWNER_B, "Owner B", "CEO", "c_level", "office", 0],
    [BOT, "Helper Bot", "Assistant", "employee", "office", 0],
  ]) {
    await client.execute({ sql: "INSERT INTO agents (id, name, title, tier, room, is_owner) VALUES (?, ?, ?, ?, ?, ?)", args: [id, name, title, tier, room, isOwner] });
  }
  await client.execute({
    sql: "INSERT INTO employee_accounts (id, agent_id, employee_id, full_name, password_hash, password_salt) VALUES (?, ?, ?, ?, ?, ?)",
    args: [EMPLOYEE_ACCOUNT, BOT, "RWS-TEST01", "Test Employee", "hash", "salt"],
  });
  for (const [key, ownerId, employeeAccountId, title] of [
    [KEY_A, OWNER_A, null, "Alpha thread"],
    [KEY_B, OWNER_B, null, "Beta thread"],
    [KEY_EMP, null, EMPLOYEE_ACCOUNT, "Employee thread"],
    [KEY_DEMO, null, null, "Demo thread"],
  ]) {
    await client.execute({
      sql: "INSERT INTO chat_sessions (session_id, agent_id, owner_id, employee_account_id, title, steer, archived_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, '', NULL, ?, ?)",
      args: [key, BOT, ownerId, employeeAccountId, title, now, now],
    });
  }
  await client.execute({
    sql: "INSERT INTO chat_messages (session_id, agent_id, role, content, source, source_label, created_at) VALUES (?, ?, 'user', 'hello alpha', 'user', '', ?)",
    args: [KEY_A, BOT, now],
  });
}

before(async () => {
  const dbModule = await import("@/platform/db/client");
  client = dbModule.client;
  // The app's own migrator (same folder core.ts uses) so ensureSeed's internal
  // migration pass sees the journal and does not re-apply.
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  const migrationsFolder = fileURLToPath(new URL("../../../../drizzle/", import.meta.url));
  await migrate(dbModule.db, { migrationsFolder });
  await insertFixture();
  repo = await import("@/features/chat/infrastructure/chat-sessions");
});

after(async () => {
  try { await client?.close?.(); } catch { /* already closed */ }
  rmSync(scratch, { recursive: true, force: true });
});

test("staff list is scoped to owner and excludes employee threads", async () => {
  const a = await repo.listChatSessions({ ownerId: OWNER_A });
  assert.deepEqual(a.map((s) => s.sessionId), [KEY_A]);
  const b = await repo.listChatSessions({ ownerId: OWNER_B });
  assert.deepEqual(b.map((s) => s.sessionId), [KEY_B]);
});

test("demo/null-owner list returns only null-owner staff sessions", async () => {
  const demo = await repo.listChatSessions({ ownerId: null });
  assert.deepEqual(demo.map((s) => s.sessionId), [KEY_DEMO]);
});

test("staff list with a bot scope excludes other bots' sessions", async () => {
  const wrongBot = await repo.listChatSessions({ ownerId: OWNER_A, agentId: 9999 });
  assert.deepEqual(wrongBot, []);
  const rightBot = await repo.listChatSessions({ ownerId: OWNER_A, agentId: BOT });
  assert.deepEqual(rightBot.map((s) => s.sessionId), [KEY_A]);
});

test("cross-principal GET returns null (404 at the route)", async () => {
  assert.equal(await repo.getChatSession({ ownerId: OWNER_B }, KEY_A), null);
  assert.equal(await repo.getChatSession({ ownerId: OWNER_A, agentId: 9999 }, KEY_A), null);
  assert.equal(await repo.getChatSession({ ownerId: OWNER_A }, KEY_EMP), null);
  assert.equal(await repo.getChatSession({ ownerId: null }, KEY_EMP), null);
  const own = await repo.getChatSession({ ownerId: OWNER_A }, KEY_A);
  assert.equal(own?.title, "Alpha thread");
});

test("ensure refuses adoption of another principal's or an employee's key", async () => {
  assert.equal(await repo.ensureChatSession({ ownerId: OWNER_B }, { sessionId: KEY_A, agentId: BOT }), null);
  assert.equal(await repo.ensureChatSession({ ownerId: OWNER_A }, { sessionId: KEY_EMP, agentId: BOT }), null);
  assert.equal(await repo.ensureChatSession({ ownerId: OWNER_A }, { sessionId: KEY_A, agentId: 9999 }), null);
});

test("rename, archive and steer from another principal are refused and change nothing", async () => {
  const renamed = await repo.renameChatSession({ ownerId: OWNER_B }, KEY_A, "Hijacked");
  assert.equal(renamed.ok, false);
  const archived = await repo.setChatSessionArchived({ ownerId: OWNER_B }, KEY_A, true);
  assert.equal(archived.ok, false);
  const steered = await repo.setChatSessionSteer({ ownerId: OWNER_B }, KEY_A, "be brief");
  assert.equal(steered.ok, false);

  const afterRow = await repo.getChatSession({ ownerId: OWNER_A }, KEY_A);
  assert.equal(afterRow?.title, "Alpha thread");
  assert.equal(afterRow?.archived, false);
  assert.equal(afterRow?.steer, "");
});

test("mutations by the owning principal succeed", async () => {
  const renamed = await repo.renameChatSession({ ownerId: OWNER_A }, KEY_A, "Alpha renamed");
  assert.equal(renamed.ok, true);
  assert.equal(renamed.session.title, "Alpha renamed");

  const steered = await repo.setChatSessionSteer({ ownerId: OWNER_A }, KEY_A, "focus on Helios");
  assert.equal(steered.ok, true);
  assert.equal(steered.session.steer, "focus on Helios");

  const archived = await repo.setChatSessionArchived({ ownerId: OWNER_A }, KEY_A, true);
  assert.equal(archived.ok, true);
  assert.equal(archived.session.archived, true);
});

test("ensure creates a principal-owned session and refuses the other owner afterwards", async () => {
  const created = await repo.ensureChatSession({ ownerId: OWNER_A }, { sessionId: "staff-owner-a-new", agentId: BOT, firstMessage: "first question" });
  assert.equal(created?.ownerId, OWNER_A);
  assert.equal(created?.title, "first question");
  assert.equal(await repo.ensureChatSession({ ownerId: OWNER_B }, { sessionId: "staff-owner-a-new", agentId: BOT }), null);
});
