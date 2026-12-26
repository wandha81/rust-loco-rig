import assert from "node:assert/strict";
import { test } from "node:test";
import { initialRequestStatus, replayVerdict } from "../../../../src/features/tooling/application/submission-plan.ts";

test("initial status: denied beats everything; approval waits only for non-direct callers", () => {
  assert.equal(initialRequestStatus({ allowed: false, requiresApproval: true }, false), "denied");
  assert.equal(initialRequestStatus({ allowed: true, requiresApproval: true }, false), "awaiting_approval");
  assert.equal(initialRequestStatus({ allowed: true, requiresApproval: true }, true), "received");
  assert.equal(initialRequestStatus({ allowed: true, requiresApproval: false }, false), "received");
});

const row = (status, extra = {}) => ({ requestId: "r1", status, hasResult: false, errorDetail: null, ...extra });

test("replay: a key reused for a different request is a mismatch regardless of status", () => {
  assert.deepEqual(replayVerdict(row("succeeded"), false), { kind: "mismatch" });
});

test("replay: each stored status maps to its documented answer", () => {
  assert.equal(replayVerdict(row("succeeded"), true).kind, "succeeded");
  assert.equal(replayVerdict(row("awaiting_approval"), true).kind, "awaiting_approval");
  for (const status of ["received", "approved", "running"]) {
    assert.deepEqual(replayVerdict(row(status), true), { kind: "in-flight", requestId: "r1", status });
  }
});

test("replay: closed requests carry their stored error, or the generic wording, and the right code", () => {
  assert.deepEqual(replayVerdict(row("denied", { errorDetail: "policy said no" }), true), {
    kind: "closed", requestId: "r1", error: "policy said no", statusCode: 409,
  });
  assert.deepEqual(replayVerdict(row("failed"), true), {
    kind: "closed", requestId: "r1", error: "This request is already failed.", statusCode: 409,
  });
  assert.equal(replayVerdict(row("expired"), true).statusCode, 410);
});
