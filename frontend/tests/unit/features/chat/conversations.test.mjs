import assert from "node:assert/strict";
import { test } from "node:test";
import {
  archiveConversation,
  renameConversation,
  steerConversation,
  STALE_CONVERSATION_REFUSAL,
} from "@/features/chat/application/conversations";
import { beginStaffChatTurn } from "@/features/chat/application/chat-turn";
import { staffSessionIsVisibleTo } from "@/features/chat/domain/session";

/**
 * Cross-principal behaviour at the application port boundary. The fake port applies
 * the same domain visibility predicate the SQL repository enforces, over in-memory
 * rows for two staff owners, an employee account, and the demo/null-owner case.
 * The repository-level SQL scope is covered by the scratch-DB integration test.
 */
const rows = new Map([
  ["staff-owner-a-1", { sessionId: "staff-owner-a-1", ownerId: 9101, agentId: 9201, employeeAccountId: null, title: "Alpha", steer: "", archived: false }],
  ["staff-owner-b-1", { sessionId: "staff-owner-b-1", ownerId: 9102, agentId: 9201, employeeAccountId: null, title: "Beta", steer: "", archived: false }],
  ["emp-session-0001", { sessionId: "emp-session-0001", ownerId: null, agentId: 9201, employeeAccountId: 9103, title: "Employee", steer: "", archived: false }],
  ["staff-nullown-1", { sessionId: "staff-nullown-1", ownerId: null, agentId: 9201, employeeAccountId: null, title: "Demo", steer: "", archived: false }],
  ["staff-archived-1", { sessionId: "staff-archived-1", ownerId: 9101, agentId: 9201, employeeAccountId: null, title: "Old", steer: "", archived: true }],
]);

function visibleRow(principal, sessionId, agentId) {
  const row = rows.get(sessionId);
  if (!row) return null;
  const scope = { ownerId: principal.ownerId, ...(principal.agentId ?? agentId) !== undefined ? { agentId: principal.agentId ?? agentId } : {} };
  return staffSessionIsVisibleTo(row, scope) ? row : null;
}

function makePorts(calls) {
  return {
    async setSteer(principal, sessionId, steer) {
      calls.push({ port: "setSteer", principal, sessionId, steer });
      const row = visibleRow(principal, sessionId);
      return row ? { ok: true, session: { steer } } : { ok: false, error: STALE_CONVERSATION_REFUSAL, field: "steer" };
    },
    async rename(principal, sessionId, title) {
      calls.push({ port: "rename", principal, sessionId, title });
      const row = visibleRow(principal, sessionId);
      return row ? { ok: true, session: { title } } : { ok: false, error: STALE_CONVERSATION_REFUSAL };
    },
    async setArchived(principal, sessionId, archived) {
      calls.push({ port: "setArchived", principal, sessionId, archived });
      const row = visibleRow(principal, sessionId);
      return row ? { ok: true, session: { archived } } : { ok: false, error: STALE_CONVERSATION_REFUSAL };
    },
  };
}

const ownerA = { ownerId: 9101 };
const ownerB = { ownerId: 9102 };

test("rename passes the principal through and succeeds for the owner", async () => {
  const calls = [];
  const result = await renameConversation(ownerA, "staff-owner-a-1", "Alpha renamed", makePorts(calls));
  assert.deepEqual(result, { ok: true, data: { title: "Alpha renamed" } });
  assert.deepEqual(calls[0].principal, ownerA);
});

test("rename by another staff owner is refused as stale", async () => {
  const result = await renameConversation(ownerB, "staff-owner-a-1", "Hijacked", makePorts([]));
  assert.deepEqual(result, { ok: false, error: STALE_CONVERSATION_REFUSAL });
});

test("archive by another staff owner is refused as stale", async () => {
  const result = await archiveConversation(ownerB, "staff-owner-a-1", true, makePorts([]));
  assert.deepEqual(result, { ok: false, error: STALE_CONVERSATION_REFUSAL });
});

test("steer by another staff owner is refused as stale", async () => {
  const result = await steerConversation(ownerB, "staff-owner-a-1", "be brief", makePorts([]));
  assert.equal(result.ok, false);
  assert.equal(result.error, STALE_CONVERSATION_REFUSAL);
});

test("staff principals cannot mutate an employee thread", async () => {
  for (const run of [
    (ports) => renameConversation(ownerA, "emp-session-0001", "Nope", ports),
    (ports) => archiveConversation(ownerA, "emp-session-0001", true, ports),
    (ports) => steerConversation(ownerA, "emp-session-0001", "be brief", ports),
  ]) {
    const result = await run(makePorts([]));
    assert.equal(result.ok, false);
    assert.equal(result.error, STALE_CONVERSATION_REFUSAL);
  }
});

test("demo/null-owner principal mutates only null-owner staff rows", async () => {
  const demo = { ownerId: null };
  assert.equal((await renameConversation(demo, "staff-nullown-1", "Demo renamed", makePorts([]))).ok, true);
  assert.equal((await renameConversation(demo, "staff-owner-a-1", "Nope", makePorts([]))).ok, false);
  assert.equal((await renameConversation(demo, "emp-session-0001", "Nope", makePorts([]))).ok, false);
});

test("invalid session keys never reach the port", async () => {
  const calls = [];
  const result = await renameConversation(ownerA, "bad key!", "Nope", makePorts(calls));
  assert.deepEqual(result, { ok: false, error: STALE_CONVERSATION_REFUSAL });
  assert.equal(calls.length, 0);
});

function makeTurnPorts() {
  return {
    sessions: {
      async ensure(principal, { sessionId, agentId }) {
        const row = visibleRow(principal, sessionId, agentId);
        return row ? { ...row } : null;
      },
    },
  };
}

test("beginStaffChatTurn loads the owner's session", async () => {
  const result = await beginStaffChatTurn(
    { principal: { ownerId: 9101, agentId: 9201 }, sessionId: "staff-owner-a-1", agentId: 9201, message: "hi" },
    makeTurnPorts(),
  );
  assert.equal(result.ok, true);
  assert.equal(result.session.sessionId, "staff-owner-a-1");
});

test("beginStaffChatTurn refuses another owner's, wrong-bot and employee sessions with 404", async () => {
  for (const input of [
    { principal: { ownerId: 9102, agentId: 9201 }, sessionId: "staff-owner-a-1", agentId: 9201, message: "hi" },
    { principal: { ownerId: 9101, agentId: 9999 }, sessionId: "staff-owner-a-1", agentId: 9999, message: "hi" },
    { principal: { ownerId: 9101, agentId: 9201 }, sessionId: "emp-session-0001", agentId: 9201, message: "hi" },
  ]) {
    const result = await beginStaffChatTurn(input, makeTurnPorts());
    assert.deepEqual(result, { ok: false, status: 404, error: "That conversation does not exist." });
  }
});

test("beginStaffChatTurn refuses archived conversations with 409", async () => {
  const result = await beginStaffChatTurn(
    { principal: { ownerId: 9101, agentId: 9201 }, sessionId: "staff-archived-1", agentId: 9201, message: "hi" },
    makeTurnPorts(),
  );
  assert.deepEqual(result, {
    ok: false,
    status: 409,
    error: "This conversation is archived. Restore it to keep talking.",
    archived: true,
  });
});
