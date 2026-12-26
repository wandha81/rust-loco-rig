import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDirectRunBody } from "../../../../src/features/tooling/domain/direct-contract.ts";

/** N1.3 — the direct-run body must be a JSON object; null, arrays and scalars are refused. */
test("JSON objects are accepted", () => {
  const body = { agentId: 1, toolName: "x", arguments: {} };
  assert.equal(parseDirectRunBody(body), body);
  assert.deepEqual(parseDirectRunBody({}), {});
});

test("top-level null, arrays and scalars are refused", () => {
  for (const value of [null, undefined, [], [{ agentId: 1 }], 0, 7, "text", true]) {
    assert.equal(parseDirectRunBody(value), null, `${JSON.stringify(value)} must be refused`);
  }
});
