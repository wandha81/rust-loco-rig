import assert from "node:assert/strict";
import { test } from "node:test";
import { approvalTiming, argumentsHashMatches, isSelfApprovalRefused } from "../../../../src/features/tooling/application/approval-rules.ts";

const HOUR = 3_600_000;

test("timing: expiry at or before now is expired, checked before the lifetime cap", () => {
  assert.equal(approvalTiming(1000, 1000, 24 * HOUR), "expired");
  assert.equal(approvalTiming(500, 1000, 24 * HOUR), "expired");
  // Both expired and over-long: the expired verdict wins, as before.
  assert.equal(approvalTiming(1000 + 48 * HOUR, 1000 + 48 * HOUR, 24 * HOUR), "expired");
});

test("timing: lifetime above the cap is refused; exactly the cap is allowed", () => {
  const now = 0;
  assert.equal(approvalTiming(24 * HOUR + 1, now, 24 * HOUR), "ttl-exceeded");
  assert.equal(approvalTiming(24 * HOUR, now, 24 * HOUR), "ok");
  assert.equal(approvalTiming(HOUR, now, 24 * HOUR), "ok");
});

test("self-approval: refused for a non-owner requester, allowed for the owner-operator's own bot", () => {
  assert.equal(isSelfApprovalRefused({ requesterAgentId: 7, approverId: 7, approverIsOwner: false }), true);
  assert.equal(isSelfApprovalRefused({ requesterAgentId: 7, approverId: 7, approverIsOwner: true }), false);
  assert.equal(isSelfApprovalRefused({ requesterAgentId: 7, approverId: 8, approverIsOwner: false }), false);
  assert.equal(isSelfApprovalRefused({ requesterAgentId: null, approverId: 8, approverIsOwner: false }), false);
});

test("arguments hash: must match the stored hash, compared case-insensitively on the decision side", () => {
  assert.equal(argumentsHashMatches("abc123", "ABC123"), true);
  assert.equal(argumentsHashMatches("abc123", "abc124"), false);
});
