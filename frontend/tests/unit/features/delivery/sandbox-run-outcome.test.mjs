import assert from "node:assert/strict";
import { test } from "node:test";
import { sandboxRunOutcome } from "../../../../src/features/delivery/domain/run-outcome.ts";

/** N2.2 — sandbox run outcomes: only succeeded is ok; every other status is named and non-2xx. */
test("only a succeeded run is ok", () => {
  assert.deepEqual(sandboxRunOutcome("succeeded"), { ok: true });
});

test("failed, cancelled and timed-out runs are named failures with non-2xx status", () => {
  assert.deepEqual(sandboxRunOutcome("failed"), { ok: false, error: "run_failed", httpStatus: 422 });
  assert.deepEqual(sandboxRunOutcome("cancelled"), { ok: false, error: "run_cancelled", httpStatus: 409 });
  assert.deepEqual(sandboxRunOutcome("timed_out"), { ok: false, error: "run_timed_out", httpStatus: 504 });
});

test("unknown or missing statuses fail closed, never success", () => {
  for (const status of [undefined, null, "", "ok", "applied", "SUCCEEDED", 1, {}]) {
    const outcome = sandboxRunOutcome(status);
    assert.equal(outcome.ok, false, `${JSON.stringify(status)} must not be success`);
    assert.ok(outcome.httpStatus >= 400);
  }
});
