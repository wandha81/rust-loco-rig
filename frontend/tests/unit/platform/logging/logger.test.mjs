import assert from "node:assert/strict";
import { test } from "node:test";
import { createLogger, formatLogLine } from "../../../../src/platform/logging/logger.ts";

/** N3.3 — structured redacted logger: shape, redaction, depth cap, error reduction. */
const FIXED = new Date("2026-12-25T00:00:00.000Z");
function capture() {
  const lines = [];
  return { lines, sink: (line) => lines.push(line) };
}

test("each entry is one JSON object with ts, level, subsystem and event", () => {
  const { lines, sink } = capture();
  createLogger("tooling.direct", sink, () => FIXED).error("tool_list_failed", { agentId: 7 });
  assert.equal(lines.length, 1);
  const record = JSON.parse(lines[0]);
  assert.deepEqual(record, {
    ts: "2026-12-25T00:00:00.000Z",
    level: "error",
    subsystem: "tooling.direct",
    event: "tool_list_failed",
    agentId: 7,
  });
});

test("secret-shaped keys are masked whatever their value", () => {
  const line = formatLogLine({
    level: "info",
    subsystem: "s",
    event: "e",
    fields: { password: "hunter2", apiToken: { nested: 1 }, cookie: "abc", harmless: "ok" },
    now: FIXED,
  });
  const record = JSON.parse(line);
  assert.equal(record.password, "[masked]");
  assert.equal(record.apiToken, "[masked]");
  assert.equal(record.cookie, "[masked]");
  assert.equal(record.harmless, "ok");
  assert.equal(line.includes("hunter2"), false);
});

test("credential-shaped strings are masked wherever they appear", () => {
  const line = formatLogLine({
    level: "warn",
    subsystem: "s",
    event: "e",
    fields: { detail: "auth failed for Bearer abc.def-ghi and ghp_0123456789abcdef" },
    now: FIXED,
  });
  assert.equal(line.includes("ghp_0123456789abcdef"), false);
  assert.equal(line.includes("Bearer abc"), false);
  assert.ok(line.includes("[masked]"));
});

test("errors are reduced to name and redacted message, never a stack", () => {
  const error = new Error("boom with sk-abcdef1234567890 inside");
  const record = JSON.parse(formatLogLine({ level: "error", subsystem: "s", event: "e", fields: { error }, now: FIXED }));
  assert.equal(record.error.name, "Error");
  assert.equal(record.error.message.includes("sk-abcdef1234567890"), false);
  assert.equal("stack" in record.error, false);
});

test("deep and circular structures are depth-capped and never throw", () => {
  const cyclic = { name: "loop" };
  cyclic.self = cyclic;
  assert.doesNotThrow(() => formatLogLine({ level: "info", subsystem: "s", event: "e", fields: { cyclic }, now: FIXED }));
  let deep = { leaf: "x" };
  for (let i = 0; i < 20; i += 1) deep = { next: deep };
  const record = JSON.parse(formatLogLine({ level: "info", subsystem: "s", event: "e", fields: { deep }, now: FIXED }));
  assert.ok(JSON.stringify(record).includes("[masked]"), "deep nesting must be masked past the cap");
});

test("long strings are bounded so one entry stays one line", () => {
  const line = formatLogLine({ level: "info", subsystem: "s", event: "e", fields: { body: "a".repeat(5000) }, now: FIXED });
  assert.equal(line.includes("\n"), false);
  assert.ok(JSON.parse(line).body.length <= 500);
});
