import assert from "node:assert/strict";
import { test } from "node:test";
import { directRunRefusal } from "../../../../src/features/tooling/application/direct-run-gate.ts";

const ALL_OK = { isPrincipal: true, consoleEnabled: true, harnessEnabled: true, registered: true, allowlisted: true };

test("a fully permitted run has no refusal", () => {
  assert.equal(directRunRefusal(ALL_OK), null);
});

test("each gate refuses with its own reason when it is the only failure", () => {
  assert.equal(directRunRefusal({ ...ALL_OK, isPrincipal: false }), "not_principal");
  assert.equal(directRunRefusal({ ...ALL_OK, consoleEnabled: false }), "console_disabled");
  assert.equal(directRunRefusal({ ...ALL_OK, harnessEnabled: false }), "harness_off");
  assert.equal(directRunRefusal({ ...ALL_OK, registered: false, allowlisted: false }), "not_registered");
  assert.equal(directRunRefusal({ ...ALL_OK, allowlisted: false }), "not_allowlisted");
});

test("the first applicable refusal wins, in the documented order", () => {
  const allFail = { isPrincipal: false, consoleEnabled: false, harnessEnabled: false, registered: false, allowlisted: false };
  assert.equal(directRunRefusal(allFail), "not_principal");
  assert.equal(directRunRefusal({ ...allFail, isPrincipal: true }), "console_disabled");
  assert.equal(directRunRefusal({ ...allFail, isPrincipal: true, consoleEnabled: true }), "harness_off");
  assert.equal(directRunRefusal({ ...allFail, isPrincipal: true, consoleEnabled: true, harnessEnabled: true }), "not_registered");
});
