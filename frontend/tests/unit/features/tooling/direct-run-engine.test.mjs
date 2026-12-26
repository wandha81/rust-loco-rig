import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_LOCAL_ANSWER_CHARS,
  MAX_TURN_CHARS,
  localToolAnswer,
  runDirectToolEngine,
  submitFailureStatus,
  toolReport,
} from "../../../../src/features/tooling/application/direct-run-engine.ts";

const CEO = { id: 1, name: "Owner", rank: "ceo", isOwner: true };
const INPUT = { agentId: 1, toolName: "files.list", toolVersion: 1, arguments: { path: "." } };

function port(overrides = {}) {
  const calls = [];
  const p = {
    calls,
    principalAgent: () => { calls.push("principal"); return "agent" in overrides ? overrides.agent : CEO; },
    registeredTool: () => { calls.push("registered"); return "registered" in overrides ? overrides.registered : { name: "files.list", capability: "files" }; },
    submit: async (request) => {
      calls.push(`submit:${request.idempotencyKey}`);
      return overrides.submit ?? { ok: true, data: { requestId: "req-1", result: { entries: ["a"] } } };
    },
    narrate: async (_agent, toolName, report, requestId) => {
      calls.push(`narrate:${toolName}:${requestId}`);
      p.lastReport = report;
      return overrides.narration ?? { kind: "no-model" };
    },
  };
  return p;
}

const deps = (overrides = {}) => ({
  consoleEnabled: () => true,
  harnessEnabled: () => true,
  allowlist: () => null,
  newId: () => "fixed-id",
  ...overrides,
});

test("a non-owner principal is refused before any submit", async () => {
  const p = port({ agent: { id: 2, name: "Bot", rank: "employee", isOwner: false } });
  const out = await runDirectToolEngine(p, INPUT, deps());
  assert.equal(out.ok, false);
  assert.equal(out.tool.status, "refused");
  assert.equal(out.answer, "Only the workspace owner-CEO may run a tool directly.");
  assert.deepEqual(p.calls, ["principal", "registered"]);
});

test("a disabled console refuses with the CEO_TOOLS_ENABLED wording and no submit", async () => {
  const p = port();
  const out = await runDirectToolEngine(p, INPUT, deps({ consoleEnabled: () => false }));
  assert.equal(out.answer, "The CEO tools console is disabled (CEO_TOOLS_ENABLED).");
  assert.equal(p.calls.some((c) => c.startsWith("submit")), false);
});

test("an unregistered tool is refused and the allowlist is not consulted", async () => {
  let allowlistRead = false;
  const p = port({ registered: undefined });
  const out = await runDirectToolEngine(p, INPUT, deps({ allowlist: () => { allowlistRead = true; return null; } }));
  assert.equal(out.answer, "files.list is not a registered tool.");
  assert.equal(allowlistRead, false);
});

test("a tool outside the allowlist is refused by name or capability", async () => {
  const p = port();
  const out = await runDirectToolEngine(p, INPUT, deps({ allowlist: () => new Set(["database"]) }));
  assert.equal(out.answer, "files.list is not enabled for the CEO tools console.");
  const allowed = await runDirectToolEngine(port(), INPUT, deps({ allowlist: () => new Set(["files"]) }));
  assert.equal(allowed.ok, true);
});

test("submit idempotency key is the bounded console namespace plus the injected id", async () => {
  const p = port();
  await runDirectToolEngine(p, INPUT, deps());
  assert.equal(p.calls.find((c) => c.startsWith("submit")), "submit:console:1:fixed-id");
});

test("submit 403 is a refusal with the policy notice; 400 is invalid; other is failed", () => {
  assert.equal(submitFailureStatus(403), "refused");
  assert.equal(submitFailureStatus(400), "invalid");
  assert.equal(submitFailureStatus(409), "failed");
  assert.equal(submitFailureStatus(undefined), "failed");
});

test("a 403 submit answer carries the request id, the policy notice, and no narration", async () => {
  const p = port({ submit: { ok: false, error: "Not allowed", requestId: "req-9", statusCode: 403 } });
  const out = await runDirectToolEngine(p, INPUT, deps());
  assert.equal(out.tool.status, "refused");
  assert.equal(out.tool.requestId, "req-9");
  assert.equal(out.notice, "The current tool policy refused this request.");
  assert.equal(p.calls.some((c) => c.startsWith("narrate")), false);
});

test("a model answer is returned with the model's source and label", async () => {
  const p = port({ narration: { kind: "answered", answer: "There are two files.", label: "Test model" } });
  const out = await runDirectToolEngine(p, INPUT, deps());
  assert.equal(out.ok, true);
  assert.equal(out.source, "model");
  assert.equal(out.sourceLabel, "Test model");
  assert.equal(out.answer, "There are two files.");
  assert.equal(out.notice, null);
  assert.deepEqual(out.result, { entries: ["a"] });
  assert.equal(out.tool.requestId, "req-1");
});

test("with no model, a missing key, or a provider failure the local answer stands in with its notice", async () => {
  const none = await runDirectToolEngine(port({ narration: { kind: "no-model" } }), INPUT, deps());
  assert.equal(none.notice, "No model is assigned to this bot, so the workspace answered from the tool result.");
  assert.equal(none.source, "local");

  const noKey = await runDirectToolEngine(port({ narration: { kind: "no-key", providerLabel: "Example" } }), INPUT, deps());
  assert.equal(noKey.notice, "No Example API key is configured, so the workspace answered from the tool result.");

  const failed = await runDirectToolEngine(port({ narration: { kind: "failed", label: "Test model" } }), INPUT, deps());
  assert.equal(failed.notice, "Test model did not respond, so the workspace answered from the tool result.");
  assert.equal(failed.ok, true, "a provider failure never changes that the tool ran");
  assert.match(failed.answer, /^files\.list ran directly — no approval was requested\./);
});

test("the report quotes the tool name, the arguments, and the bounded result", async () => {
  const p = port({ narration: { kind: "no-model" } });
  await runDirectToolEngine(p, INPUT, deps());
  assert.match(p.lastReport, /ran the tool `files\.list`/);
  assert.match(p.lastReport, /"path":"\."/);
});

test("an oversized result is cut inside the turn bound, and the local answer repeats only the bounded text", () => {
  const big = "x".repeat(MAX_TURN_CHARS * 2);
  const report = toolReport(INPUT, big);
  assert.ok(report.length <= MAX_TURN_CHARS + 80, `report ${report.length} within bound`);
  assert.match(report, /the result was cut here/);
  const answer = localToolAnswer(INPUT, "succeeded", big);
  assert.ok(answer.includes("…"));
  assert.ok(answer.length < MAX_LOCAL_ANSWER_CHARS + 200);
});

test("an invalid request is answered as not run, never as having run", () => {
  assert.equal(localToolAnswer(INPUT, "invalid", "", "bad path"), "files.list did not run: bad path");
  assert.doesNotMatch(localToolAnswer(INPUT, "invalid", "", "bad path"), /ran directly/);
});

test("refusal and failure local answers keep their wording", () => {
  assert.equal(localToolAnswer(INPUT, "refused", "", "nope"), "files.list did not run: nope");
  assert.equal(localToolAnswer(INPUT, "failed", "", "boom"), "files.list ran but did not finish: boom");
});
