import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  sdlcDelegationMasterEnabled,
  toolCapabilityFlagEnabled,
  toolHarnessEnabled,
} from "../../../../src/platform/config/tool-flags.ts";

/** N3.4 slice 1 — tool-harness flags keep their exact-literal semantics (default off). */
const KEYS = [
  "TOOL_HARNESS_ENABLED",
  "SDLC_DELEGATION_ENABLED",
  "TOOL_FILES_ENABLED",
  "TOOL_RIMORA_API_ENABLED",
  "TOOL_GOOGLE_DRIVE_ENABLED",
];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

test("harness flag is on only for the exact literal \"1\"", () => {
  delete process.env.TOOL_HARNESS_ENABLED;
  assert.equal(toolHarnessEnabled(), false);
  for (const value of ["true", "yes", " 1", "1 ", "0", ""]) {
    process.env.TOOL_HARNESS_ENABLED = value;
    assert.equal(toolHarnessEnabled(), false, `value ${JSON.stringify(value)}`);
  }
  process.env.TOOL_HARNESS_ENABLED = "1";
  assert.equal(toolHarnessEnabled(), true);
});

test("SDLC delegation master switch is on only for the exact literal \"true\"", () => {
  delete process.env.SDLC_DELEGATION_ENABLED;
  assert.equal(sdlcDelegationMasterEnabled(), false);
  for (const value of ["1", "TRUE", "yes", " true"]) {
    process.env.SDLC_DELEGATION_ENABLED = value;
    assert.equal(sdlcDelegationMasterEnabled(), false, `value ${JSON.stringify(value)}`);
  }
  process.env.SDLC_DELEGATION_ENABLED = "true";
  assert.equal(sdlcDelegationMasterEnabled(), true);
});

test("capability switches map each known capability to its own flag", () => {
  process.env.TOOL_FILES_ENABLED = "1";
  assert.equal(toolCapabilityFlagEnabled("files"), true);
  assert.equal(toolCapabilityFlagEnabled("rimora"), false);
  process.env.TOOL_RIMORA_API_ENABLED = "1";
  assert.equal(toolCapabilityFlagEnabled("rimora"), true);
  process.env.TOOL_GOOGLE_DRIVE_ENABLED = "true";
  assert.equal(toolCapabilityFlagEnabled("google_drive"), false, "capability flags use \"1\", not \"true\"");
});

test("unknown and prototype-named capabilities are never enabled", () => {
  for (const name of ["", "unknown", "constructor", "__proto__", "toString", "hasOwnProperty"]) {
    assert.equal(toolCapabilityFlagEnabled(name), false, name);
  }
});
