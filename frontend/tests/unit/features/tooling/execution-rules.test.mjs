import assert from "node:assert/strict";
import { test } from "node:test";
import { resultRejection, terminalOutcome } from "../../../../src/features/tooling/application/execution-rules.ts";

test("result: a value with no JSON form is a validation rejection with the documented wording", () => {
  assert.deepEqual(resultRejection(undefined, 0, 100), { category: "validation", detail: "The tool returned a non-JSON result." });
});

test("result: the byte limit is inclusive; one byte over is rejected with the limit in the wording", () => {
  assert.equal(resultRejection('"abc"', 5, 5), null);
  assert.deepEqual(resultRejection('"abcd"', 6, 5), { category: "validation", detail: "Tool result exceeds the 5-byte limit." });
});

test("result: the rejection detail is bounded like every persisted error", () => {
  const rejection = resultRejection("x", 10_000_000, 1);
  assert.ok(rejection.detail.length <= 500);
});

test("terminal: success, denied (403), and every other failure (400)", () => {
  assert.deepEqual(terminalOutcome(null), { kind: "succeeded" });
  assert.deepEqual(terminalOutcome({ category: "denied" }), { kind: "failed", category: "denied", statusCode: 403 });
  for (const category of ["validation", "timeout", "internal"]) {
    assert.deepEqual(terminalOutcome({ category }), { kind: "failed", category, statusCode: 400 });
  }
});
