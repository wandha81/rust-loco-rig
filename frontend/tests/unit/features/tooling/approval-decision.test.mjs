import assert from "node:assert/strict";
import { test } from "node:test";
import { decideToolApproval } from "../../../../src/features/tooling/application/approval-decision.ts";

const HOUR = 3_600_000;
const NOW = new Date("2026-12-25T10:00:00Z");
const HASH = "a".repeat(64);
const TOKEN = "b".repeat(64);

function fakePort(overrides = {}) {
  const calls = [];
  const base = {
    request: { requestId: "r1", status: "awaiting_approval", principalAgentId: 7, argumentsHash: HASH },
    approver: { id: 1, name: "Owner", isOwner: true },
    requesterActive: true,
    tokenUsed: false,
    revalidation: { ok: true, args: { x: 1 } },
    commitOk: true,
    denial: { recorded: true },
    startOk: true,
    currentStatusValue: "awaiting_approval",
  };
  const o = { ...base, ...overrides };
  const port = {
    loadRequest: async (id) => { calls.push(`load:${id}`); return o.request; },
    resolveApprover: async () => { calls.push("approver"); return o.approver; },
    isRequesterActive: async () => { calls.push("requester"); return o.requesterActive; },
    commitDecision: async (decision) => {
      calls.push(`commit:${decision}`);
      if (!o.commitOk) return null;
      return { requestId: "r1", status: decision === "approved" ? "approved" : decision };
    },
    recordDenial: async (_req, _approver, reason) => { calls.push(`deny:${reason}`); return o.denial; },
    isTokenUsed: async () => { calls.push("token"); return o.tokenUsed; },
    revalidate: async () => { calls.push("revalidate"); return o.revalidation; },
    startRunning: async () => { calls.push("start"); return o.startOk ? { started: true } : null; },
    execute: async (_started, args) => { calls.push(`execute:${JSON.stringify(args)}`); return { ok: true, data: { requestId: "r1", status: "succeeded" } }; },
    currentStatus: async () => { calls.push("status"); return o.currentStatusValue; },
  };
  return { port, calls };
}

const command = (decision = "approved", overrides = {}) => ({
  requestId: "r1",
  decision,
  authenticatedApprover: { id: 1 },
  tokenHash: TOKEN,
  argumentsHashAtDecision: HASH,
  channelEvidence: { source: "ai" },
  expiresAt: new Date(NOW.getTime() + HOUR),
  ...overrides,
});
const deps = { now: () => NOW, maxTtlMs: 24 * HOUR };

test("approved path runs every step in the documented order", async () => {
  const { port, calls } = fakePort();
  const verdict = await decideToolApproval(port, command(), deps);
  assert.deepEqual(calls, [
    "load:r1", "approver", "requester", "token", "revalidate", "commit:approved", "start", "execute:{\"x\":1}",
  ]);
  assert.equal(verdict.kind, "executed");
});

test("the token check runs after the hash check, before any write", async () => {
  const { port, calls } = fakePort({ tokenUsed: true });
  const verdict = await decideToolApproval(port, command(), deps);
  assert.equal(verdict.kind, "token-reused");
  assert.deepEqual(calls, ["load:r1", "approver", "requester", "token"]);
});

test("rejection commits without revalidating or executing", async () => {
  const { port, calls } = fakePort();
  const verdict = await decideToolApproval(port, command("rejected"), deps);
  assert.deepEqual(calls, ["load:r1", "approver", "requester", "token", "commit:rejected"]);
  assert.deepEqual(verdict, { kind: "rejected", requestId: "r1", status: "rejected" });
});

test("expired approval is committed as expired and returns the expired verdict", async () => {
  const { port, calls } = fakePort();
  const verdict = await decideToolApproval(port, command("approved", { expiresAt: new Date(NOW.getTime() - 1) }), deps);
  assert.deepEqual(calls, ["load:r1", "approver", "requester", "commit:expired"]);
  assert.deepEqual(verdict, { kind: "expired", requestId: "r1" });
});

test("expiry beyond the cap is refused with no write", async () => {
  const { port, calls } = fakePort();
  const verdict = await decideToolApproval(port, command("approved", { expiresAt: new Date(NOW.getTime() + 48 * HOUR) }), deps);
  assert.equal(verdict.kind, "ttl-exceeded");
  assert.deepEqual(calls, ["load:r1", "approver", "requester"]);
});

test("a hash mismatch records a denial and never commits", async () => {
  const { port, calls } = fakePort();
  const verdict = await decideToolApproval(port, command("approved", { argumentsHashAtDecision: "c".repeat(64) }), deps);
  assert.deepEqual(calls, ["load:r1", "approver", "requester", "deny:Approval does not match the stored arguments."]);
  assert.deepEqual(verdict, { kind: "denied", requestId: "r1", reason: "Approval does not match the stored arguments.", conflictStatus: null });
});

test("a failed revalidation denies with the revalidation reason", async () => {
  const { port, calls } = fakePort({ revalidation: { ok: false, reason: "Tool version not found; approval was denied." } });
  const verdict = await decideToolApproval(port, command(), deps);
  assert.deepEqual(calls.slice(-2), ["revalidate", "deny:Tool version not found; approval was denied."]);
  assert.equal(verdict.reason, "Tool version not found; approval was denied.");
});

test("a retired requester is denied before any timing or token check", async () => {
  const { port, calls } = fakePort({ requesterActive: false });
  const verdict = await decideToolApproval(port, command(), deps);
  assert.deepEqual(calls, ["load:r1", "approver", "requester", "deny:The requesting bot is no longer active."]);
  assert.equal(verdict.kind, "denied");
});

test("a denial that loses the race reports the status that won", async () => {
  const { port } = fakePort({ requesterActive: false, denial: { recorded: false, currentStatus: "expired" } });
  const verdict = await decideToolApproval(port, command(), deps);
  assert.deepEqual(verdict, { kind: "denied", requestId: "r1", reason: "The requesting bot is no longer active.", conflictStatus: "expired" });
});

test("a failed commit reads the current status for the transition-failed verdict", async () => {
  const { port, calls } = fakePort({ commitOk: false, currentStatusValue: "approved" });
  const verdict = await decideToolApproval(port, command(), deps);
  assert.deepEqual(calls.slice(-2), ["commit:approved", "status"]);
  assert.deepEqual(verdict, { kind: "transition-failed", requestId: "r1", currentStatus: "approved" });
});

test("a request that is no longer awaiting approval is reported without any write", async () => {
  const { port, calls } = fakePort({ request: { requestId: "r1", status: "approved", principalAgentId: 7, argumentsHash: HASH } });
  const verdict = await decideToolApproval(port, command(), deps);
  assert.deepEqual(calls, ["load:r1"]);
  assert.deepEqual(verdict, { kind: "not-awaiting", requestId: "r1", status: "approved" });
});

test("a missing request and a non-operator approver are refused", async () => {
  const missing = fakePort({ request: null });
  assert.deepEqual(await decideToolApproval(missing.port, command(), deps), { kind: "not-found" });
  const refused = fakePort({ approver: null });
  assert.deepEqual(await decideToolApproval(refused.port, command(), deps), { kind: "approver-refused", requestId: "r1" });
});

test("a non-owner approver cannot approve its own bot's request; the owner can", async () => {
  const self = { request: { requestId: "r1", status: "awaiting_approval", principalAgentId: 7, argumentsHash: HASH } };
  const nonOwner = fakePort({ ...self, approver: { id: 7, name: "Bot", isOwner: false } });
  assert.equal((await decideToolApproval(nonOwner.port, command(), deps)).kind, "self-approval-refused");
  const owner = fakePort({ ...self, approver: { id: 7, name: "Owner", isOwner: true } });
  assert.equal((await decideToolApproval(owner.port, command(), deps)).kind, "executed");
});

test("a failed start after approval reports start-failed", async () => {
  const { port } = fakePort({ startOk: false });
  assert.deepEqual(await decideToolApproval(port, command(), deps), { kind: "start-failed", requestId: "r1" });
});
