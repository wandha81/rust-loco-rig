import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, beforeEach, test } from "node:test";

/**
 * N4.1 slice 5 — database-level evidence for the approval adapter (CR §11.14). Runs the real
 * `submitApprovalDecision` against a scratch SQLite database migrated with the app's own migrations.
 * Every refusal is checked for "no side effect" in the stored rows, and the approved path is checked
 * end to end: the file is created in the toolspace and the request row reaches `succeeded`.
 */
const scratch = mkdtempSync(path.join(tmpdir(), "rimora-n4-1-approval-"));
const toolspace = path.join(scratch, "toolspace");
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db")}`;
delete process.env.TURSO_DATABASE_URL;
process.env.TOOL_HARNESS_ENABLED = "1";
process.env.TOOL_FILES_ENABLED = "1";
process.env.TOOLSPACE_ROOT = toolspace;

const OWNER = 9401;
const BOT = 9402;
const RETIRED_BOT = 9403;
const TOKEN_TAKEN = createHash("sha256").update("token-already-used").digest("hex");

let db;
let schema;
let eq;
let hashPassword;
let submitApprovalDecision;
let validateRequestedTool;
let insertToolRequest;
let getToolRequest;

const sha = (value) => createHash("sha256").update(value).digest("hex");
const oneHour = () => new Date(Date.now() + 60 * 60 * 1000);

async function requestRow(requestId) {
  const [row] = await db.select().from(schema.toolExecutionRequests).where(eq(schema.toolExecutionRequests.requestId, requestId)).limit(1);
  return row ?? null;
}

async function approvalRowsFor(requestId) {
  return db.select().from(schema.toolApprovals).where(eq(schema.toolApprovals.requestId, requestId));
}

async function awaitingRequest(args, { agentId = BOT, toolName = "files.create" } = {}) {
  const requestId = randomUUID();
  const validated = validateRequestedTool(toolName, 1, args);
  assert.equal(validated.ok, true, `fixture arguments must validate: ${validated.ok ? "" : validated.error}`);
  const now = new Date();
  await insertToolRequest({
    requestId,
    toolName,
    toolVersion: 1,
    argumentsJson: args,
    argumentsHash: validated.argumentsHash,
    principalAgentId: agentId,
    principalNameSnapshot: agentId === BOT ? "Bot" : "Retired Bot",
    principalSource: "ai",
    source: "ai",
    idempotencyKey: `approval-${requestId}`,
    status: "awaiting_approval",
    policyVersion: 1,
    createdAt: now,
    updatedAt: now,
  });
  return { requestId, argumentsHash: validated.argumentsHash };
}

function decision(requestId, argumentsHash, overrides = {}) {
  return {
    requestId,
    decision: "approved",
    authenticatedApprover: { id: OWNER, name: "Chief Executive", isOperator: true },
    tokenHash: sha(randomUUID()),
    argumentsHashAtDecision: argumentsHash,
    channelEvidence: { source: "ai" },
    expiresAt: oneHour(),
    ...overrides,
  };
}

before(async () => {
  // The toolspace root must exist as a real directory; the file tools refuse otherwise.
  mkdirSync(toolspace, { recursive: true });
  const dbModule = await import("@/platform/db/client");
  db = dbModule.db;
  schema = await import("@/platform/db/schema/index");
  ({ eq } = await import("drizzle-orm"));
  ({ hashPassword } = await import("@/platform/auth/password"));
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../../../../drizzle/", import.meta.url)) });

  const { client } = dbModule;
  for (const [id, name, rank, owner, retired] of [
    [OWNER, "Chief Executive", "ceo", 1, 0],
    [BOT, "Bot", "staff", 0, 0],
    [RETIRED_BOT, "Retired Bot", "staff", 0, 1],
  ]) {
    await client.execute({
      sql: "INSERT INTO agents (id, name, title, tier, room, is_owner, rank, is_retired) VALUES (?, ?, 'Lead', 'manager', 'office', ?, ?, ?)",
      args: [id, name, owner, rank, retired],
    });
  }
  const digest = hashPassword("operator-password-123");
  await db.insert(schema.authUsers).values({
    id: 1,
    agentId: OWNER,
    enterpriseName: "RIMORA",
    username: "operator",
    passwordHash: digest.hash,
    passwordSalt: digest.salt,
    mustChangePassword: false,
    isActive: true,
    isOperator: true,
  });

  ({ submitApprovalDecision } = await import("@/features/tooling/infrastructure/orchestrator-approvals"));
  ({ validateRequestedTool } = await import("@/features/tooling/infrastructure/orchestrator-execution"));
  ({ insertToolRequest, getToolRequest } = await import("@/features/tooling/infrastructure/persistence/tool-requests"));

  // A token that an earlier decision has already consumed.
  const seeded = await awaitingRequest({ path: "seed/used.txt", content: "seed" });
  await db.insert(schema.toolApprovals).values({
    requestId: seeded.requestId,
    tokenHash: TOKEN_TAKEN,
    decision: "rejected",
    authenticatedApproverId: OWNER,
    approverNameSnapshot: "Chief Executive",
    channelEvidence: { source: "ai" },
    expiresAt: oneHour(),
    decidedAt: new Date(),
    argumentsHashAtDecision: seeded.argumentsHash,
  });
  await db.update(schema.toolExecutionRequests).set({ status: "rejected" }).where(eq(schema.toolExecutionRequests.requestId, seeded.requestId));
});

after(() => {
  rmSync(scratch, { recursive: true, force: true });
});

beforeEach(() => {
  process.env.TOOL_FILES_ENABLED = "1";
});

test("approved path: the owner's approval runs files.create in the toolspace and the row reaches succeeded", async () => {
  const { requestId, argumentsHash } = await awaitingRequest({ path: "approved/a.txt", content: "approved content" });
  const result = await submitApprovalDecision(decision(requestId, argumentsHash));
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.data.status, "succeeded");
  assert.equal(readFileSync(path.join(toolspace, "approved/a.txt"), "utf8"), "approved content");
  assert.equal((await requestRow(requestId)).status, "succeeded");
  const approvals = await approvalRowsFor(requestId);
  assert.equal(approvals.length, 1);
  assert.equal(approvals[0].decision, "approved");
  assert.equal(approvals[0].authenticatedApproverId, OWNER);
});

test("rejection records the rejection, creates nothing, and runs no tool", async () => {
  const { requestId, argumentsHash } = await awaitingRequest({ path: "rejected/b.txt", content: "never" });
  const result = await submitApprovalDecision(decision(requestId, argumentsHash, { decision: "rejected" }));
  assert.equal(result.ok, true);
  assert.equal(result.data.status, "rejected");
  assert.equal((await requestRow(requestId)).status, "rejected");
  assert.equal(existsSync(path.join(toolspace, "rejected/b.txt")), false);
});

test("a mismatched arguments hash denies the request in the database and writes no approval", async () => {
  const { requestId } = await awaitingRequest({ path: "mismatch/c.txt", content: "x" });
  const result = await submitApprovalDecision(decision(requestId, sha("different arguments")));
  assert.equal(result.ok, false);
  assert.equal(result.statusCode, 403);
  assert.equal(result.error, "Approval does not match the stored arguments.");
  const row = await requestRow(requestId);
  assert.equal(row.status, "denied");
  assert.equal(row.errorCategory, "denied");
  assert.equal(row.errorDetail, "Approval does not match the stored arguments.");
  assert.equal((await approvalRowsFor(requestId)).length, 0);
});

test("a token that was already used is refused with no state change", async () => {
  const { requestId, argumentsHash } = await awaitingRequest({ path: "reuse/d.txt", content: "x" });
  const result = await submitApprovalDecision(decision(requestId, argumentsHash, { tokenHash: TOKEN_TAKEN }));
  assert.equal(result.ok, false);
  assert.equal(result.statusCode, 409);
  assert.equal(result.error, "Approval token has already been used.");
  assert.equal((await requestRow(requestId)).status, "awaiting_approval");
});

test("an expired approval is committed as expired and returns 410", async () => {
  const { requestId, argumentsHash } = await awaitingRequest({ path: "expired/e.txt", content: "x" });
  const result = await submitApprovalDecision(decision(requestId, argumentsHash, { expiresAt: new Date(Date.now() - 1000) }));
  assert.equal(result.ok, false);
  assert.equal(result.statusCode, 410);
  assert.equal((await requestRow(requestId)).status, "expired");
  assert.equal(existsSync(path.join(toolspace, "expired/e.txt")), false);
});

test("an approval lifetime beyond 24 hours is refused with 400 and no write", async () => {
  const { requestId, argumentsHash } = await awaitingRequest({ path: "long/f.txt", content: "x" });
  const result = await submitApprovalDecision(decision(requestId, argumentsHash, { expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000) }));
  assert.equal(result.statusCode, 400);
  assert.equal(result.error, "Approval expiry exceeds the 24-hour limit.");
  assert.equal((await requestRow(requestId)).status, "awaiting_approval");
});

test("a claim that is not the active operator is refused with 403 and no write", async () => {
  const { requestId, argumentsHash } = await awaitingRequest({ path: "claim/g.txt", content: "x" });
  const result = await submitApprovalDecision(decision(requestId, argumentsHash, {
    authenticatedApprover: { id: BOT, name: "Bot", isOperator: true },
  }));
  assert.equal(result.statusCode, 403);
  assert.equal(result.error, "Only the active workspace owner-operator may approve tool requests.");
  assert.equal((await requestRow(requestId)).status, "awaiting_approval");
});

test("a retired requesting bot is denied in the database before any approval is written", async () => {
  const { requestId, argumentsHash } = await awaitingRequest({ path: "retired/h.txt", content: "x" }, { agentId: RETIRED_BOT });
  const result = await submitApprovalDecision(decision(requestId, argumentsHash));
  assert.equal(result.statusCode, 403);
  assert.equal(result.error, "The requesting bot is no longer active.");
  assert.equal((await requestRow(requestId)).status, "denied");
  assert.equal((await approvalRowsFor(requestId)).length, 0);
});

test("a policy change between request and approval denies with the policy reason, not a write", async () => {
  const { requestId, argumentsHash } = await awaitingRequest({ path: "policy/i.txt", content: "x" });
  process.env.TOOL_FILES_ENABLED = "0";
  try {
    const result = await submitApprovalDecision(decision(requestId, argumentsHash));
    assert.equal(result.statusCode, 403);
    assert.equal(result.error, "File capability disabled.");
  } finally {
    process.env.TOOL_FILES_ENABLED = "1";
  }
  const row = await requestRow(requestId);
  assert.equal(row.status, "denied");
  assert.equal(row.errorDetail, "File capability disabled.");
  assert.equal(existsSync(path.join(toolspace, "policy/i.txt")), false);
});

test("an unknown request id is 404; a resolved request is 409 with its current state", async () => {
  const missing = await submitApprovalDecision(decision(randomUUID(), sha("x")));
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.error, "Tool request not found.");

  const { requestId, argumentsHash } = await awaitingRequest({ path: "resolved/j.txt", content: "x" });
  await submitApprovalDecision(decision(requestId, argumentsHash, { decision: "rejected" }));
  const again = await submitApprovalDecision(decision(requestId, argumentsHash));
  assert.equal(again.statusCode, 409);
  assert.equal(again.error, "Request already resolved — current state: rejected");
  assert.equal((await getToolRequest(requestId)).status, "rejected");
});
