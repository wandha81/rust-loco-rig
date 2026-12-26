import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

/**
 * N1.1 — password rotation revokes every other session of the account, deliberately and in the
 * same transaction as the credential change. Other accounts are never affected. A failed rotation
 * revokes nothing. Scratch SQLite DB migrated with the app's own migrations.
 */
const scratch = mkdtempSync(path.join(tmpdir(), "rimora-n1-1-rotation-"));
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db")}`;
delete process.env.TURSO_DATABASE_URL;

const CEO_AGENT = 9301;
const OTHER_AGENT = 9302;
const OLD_PASSWORD = "initial-password-123";
const NEW_PASSWORD = "rotated-password-456";

let db;
let schema;
let credentials;
let hashPassword;
let eq;
let and;
let isNull;

const sessionId = (suffix) => `${suffix}`.padEnd(43, "x");

async function revokedAt(id) {
  const [row] = await db.select().from(schema.authSessions).where(eq(schema.authSessions.id, id)).limit(1);
  return row?.revokedAt ?? null;
}

async function seedAccount({ userId, agentId, username }) {
  const digest = hashPassword(OLD_PASSWORD);
  await db.insert(schema.authUsers).values({
    id: userId,
    agentId,
    enterpriseName: "RIMORA",
    username,
    passwordHash: digest.hash,
    passwordSalt: digest.salt,
    mustChangePassword: false,
    isActive: true,
    isOperator: userId === 1,
  });
}

async function seedSession(id, userId) {
  const now = Date.now();
  await db.insert(schema.authSessions).values({
    id,
    userId,
    createdAt: new Date(now),
    expiresAt: new Date(now + 60_000),
    userAgentHash: "",
  });
}

before(async () => {
  const dbModule = await import("@/platform/db/client");
  db = dbModule.db;
  schema = await import("@/platform/db/schema/index");
  ({ and, eq, isNull } = await import("drizzle-orm"));
  ({ hashPassword } = await import("@/platform/auth/password"));
  credentials = await import("@/features/identity/infrastructure/credentials");
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../../../../drizzle/", import.meta.url)) });

  const { client } = dbModule;
  for (const [id, name, rank, owner] of [[CEO_AGENT, "Chief Executive", "ceo", 1], [OTHER_AGENT, "Other Operator", "cto", 0]]) {
    await client.execute({
      sql: "INSERT INTO agents (id, name, title, tier, room, is_owner, rank, is_retired) VALUES (?, ?, 'Lead', 'manager', 'office', ?, ?, 0)",
      args: [id, name, owner, rank],
    });
  }
  await seedAccount({ userId: 1, agentId: CEO_AGENT, username: "operator" });
  await seedAccount({ userId: 2, agentId: OTHER_AGENT, username: "second-account" });
});

after(() => {
  rmSync(scratch, { recursive: true, force: true });
});

test("a successful rotation revokes every other session of the account and leaves other accounts alone", async () => {
  await seedSession(sessionId("a-laptop"), 1);
  await seedSession(sessionId("b-phone"), 1);
  await seedSession(sessionId("c-other-account"), 2);

  const result = await credentials.changeWorkspacePassword({
    userId: 1,
    currentPassword: OLD_PASSWORD,
    newPassword: NEW_PASSWORD,
    confirmPassword: NEW_PASSWORD,
  });
  assert.deepEqual(result, { ok: true });

  assert.notEqual(await revokedAt(sessionId("a-laptop")), null, "laptop session must be revoked");
  assert.notEqual(await revokedAt(sessionId("b-phone")), null, "phone session must be revoked");
  assert.equal(await revokedAt(sessionId("c-other-account")), null, "another account's session must survive");
});

test("the rotated password is the only one that verifies afterwards", async () => {
  const [user] = await db.select().from(schema.authUsers).where(eq(schema.authUsers.id, 1)).limit(1);
  const { verifyPassword } = await import("@/platform/auth/password");
  assert.equal(verifyPassword(NEW_PASSWORD, user.passwordHash, user.passwordSalt), true);
  assert.equal(verifyPassword(OLD_PASSWORD, user.passwordHash, user.passwordSalt), false);
});

test("a rejected rotation revokes nothing", async () => {
  await seedSession(sessionId("d-still-open"), 1);
  const refusals = [
    { currentPassword: "wrong-current-password", newPassword: "another-long-password-1", confirmPassword: "another-long-password-1" },
    { currentPassword: NEW_PASSWORD, newPassword: "another-long-password-1", confirmPassword: "mismatch-password-22" },
    { currentPassword: NEW_PASSWORD, newPassword: "short", confirmPassword: "short" },
  ];
  for (const form of refusals) {
    const result = await credentials.changeWorkspacePassword({ userId: 1, ...form });
    assert.equal(result.ok, false);
    assert.equal(await revokedAt(sessionId("d-still-open")), null, "a refused rotation must not revoke sessions");
  }
});

test("only open sessions are marked; a revoked session keeps its original revocation time", async () => {
  const [before] = await db.select().from(schema.authSessions).where(eq(schema.authSessions.id, sessionId("a-laptop"))).limit(1);
  await credentials.changeWorkspacePassword({
    userId: 1,
    currentPassword: NEW_PASSWORD,
    newPassword: "third-password-789012",
    confirmPassword: "third-password-789012",
  });
  const [after] = await db.select().from(schema.authSessions).where(eq(schema.authSessions.id, sessionId("a-laptop"))).limit(1);
  assert.equal(after.revokedAt.getTime(), before.revokedAt.getTime(), "an earlier revocation must not be overwritten");
  const open = await db.select().from(schema.authSessions)
    .where(and(eq(schema.authSessions.userId, 1), isNull(schema.authSessions.revokedAt)));
  assert.equal(open.length, 0, "no open session may survive a rotation");
});
