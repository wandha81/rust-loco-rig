import assert from "node:assert/strict";
import { test } from "node:test";
import { toToolOutcomeView } from "../../../../src/features/tooling/application/outcome-view.ts";

const base = {
  requestId: "11111111-1111-4111-8111-111111111111",
  toolName: "files.read",
  status: "succeeded",
  resultJson: null,
  errorCategory: null,
  createdAt: new Date("2026-12-25T10:00:00.000Z"),
  updatedAt: new Date("2026-12-25T10:05:00.000Z"),
};

test("a row with no result or error maps to the base fields only, with ISO timestamps", () => {
  assert.deepEqual(toToolOutcomeView(base), {
    requestId: base.requestId,
    toolName: "files.read",
    status: "succeeded",
    createdAt: "2026-12-25T10:00:00.000Z",
    updatedAt: "2026-12-25T10:05:00.000Z",
  });
});

test("resultJson is included whenever it is not null, including falsy values", () => {
  assert.equal(toToolOutcomeView({ ...base, resultJson: { ok: true } }).resultJson.ok, true);
  assert.equal("resultJson" in toToolOutcomeView({ ...base, resultJson: 0 }), true);
  assert.equal("resultJson" in toToolOutcomeView({ ...base, resultJson: null }), false);
});

test("errorCategory is included only when truthy", () => {
  assert.equal(toToolOutcomeView({ ...base, errorCategory: "denied" }).errorCategory, "denied");
  assert.equal("errorCategory" in toToolOutcomeView({ ...base, errorCategory: null }), false);
  assert.equal("errorCategory" in toToolOutcomeView({ ...base, errorCategory: "" }), false);
});
