import assert from "node:assert/strict";
import { test } from "node:test";
import {
  storedRequestMatches,
  validateSubmissionEnvelope,
} from "../../../../src/features/tooling/application/submission-rules.ts";

/** N4.1 slice 1 — pure submission rules: envelope validation and idempotent identity. */
const known = (v) => v === "ai" || v === "mcp" || v === "email" || v === "telegram" || v === "system";
const good = () => ({
  toolName: "db.projects.list",
  toolVersion: 1,
  principal: { agentId: 7, source: "ai" },
  source: "ai",
  idempotencyKey: "req-1.a:b",
});

test("a well-formed envelope passes", () => {
  assert.equal(validateSubmissionEnvelope(good(), known), null);
});

test("each envelope rule reports its own message", () => {
  const cases = [
    [null, "Tool request is invalid."],
    [{ ...good(), toolName: "x" }, "Tool name is invalid."],
    [{ ...good(), toolName: "Bad.Name" }, "Tool name is invalid."],
    [{ ...good(), toolName: "a.b.c.d" }, "Tool name is invalid."],
    [{ ...good(), toolVersion: 0 }, "Tool version is invalid."],
    [{ ...good(), toolVersion: 1.5 }, "Tool version is invalid."],
    [{ ...good(), principal: null }, "Tool principal is invalid."],
    [{ ...good(), principal: { agentId: 0, source: "ai" } }, "Tool principal is invalid."],
    [{ ...good(), principal: { agentId: 1.5, source: "ai" } }, "Tool principal is invalid."],
    [{ ...good(), source: "robot" }, "Tool source is invalid."],
    [{ ...good(), principal: { agentId: 7, source: "mcp" } }, "Tool source is invalid."],
    [{ ...good(), idempotencyKey: "" }, "Idempotency key is invalid."],
    [{ ...good(), idempotencyKey: "has space" }, "Idempotency key is invalid."],
    [{ ...good(), idempotencyKey: "k".repeat(201) }, "Idempotency key is invalid."],
  ];
  for (const [input, message] of cases) {
    assert.equal(validateSubmissionEnvelope(input, known), message, JSON.stringify(input));
  }
});

test("the source predicate is an injected port: a rejecting port fails the source rule", () => {
  assert.equal(validateSubmissionEnvelope(good(), () => false), "Tool source is invalid.");
});

test("a system principal with no agent id is valid", () => {
  assert.equal(validateSubmissionEnvelope({ ...good(), principal: { agentId: null, source: "system" }, source: "system" }, known), null);
});

test("stored request identity matches only the same tool, arguments, principal and source", () => {
  const row = {
    toolName: "db.projects.list", toolVersion: 1, argumentsHash: "h1",
    principalAgentId: 7, principalSource: "ai", source: "ai",
  };
  const input = { toolName: "db.projects.list", toolVersion: 1, principal: { agentId: 7, source: "ai" }, source: "ai" };
  assert.equal(storedRequestMatches(row, input, "h1"), true);
  assert.equal(storedRequestMatches(row, input, "h2"), false, "different arguments");
  assert.equal(storedRequestMatches(row, { ...input, toolVersion: 2 }, "h1"), false, "different version");
  assert.equal(storedRequestMatches(row, { ...input, principal: { agentId: 8, source: "ai" } }, "h1"), false, "different agent");
  assert.equal(storedRequestMatches(row, { ...input, source: "mcp" }, "h1"), false, "different source");
});
