import assert from "node:assert/strict";
import { test } from "node:test";
import {
  attributesCarryContent,
  sanitizeSpanAttributes,
} from "@/features/telemetry/infrastructure/semconv";

/**
 * WP3 redaction evidence (ADR-0030 D8): the allow-list in the telemetry
 * feature is the ONLY path attributes take into the span store. Prompt /
 * completion content keys are never allow-listed, values and batches are
 * bounded, and only hashes of content may appear.
 */

test("allow-listed GenAI and RIMORA keys survive; content and secret keys are dropped", () => {
  const clean = sanitizeSpanAttributes({
    "gen_ai.request.model": "demo-model",
    "gen_ai.usage.input_tokens": 12,
    "rimora.phase": "coding",
    "rimora.prompt_hash": "abc123",
    "gen_ai.prompt": "the full prompt text",
    "llm.prompts": ["secret prompt"],
    "input.messages": [{ role: "user" }],
    "authorization": "Bearer token-value",
    "x-api-key": "sk-live-123",
    "custom.attribute": "not allow-listed",
  });
  assert.deepEqual(Object.keys(clean).sort(), [
    "gen_ai.request.model",
    "gen_ai.usage.input_tokens",
    "rimora.phase",
    "rimora.prompt_hash",
  ]);
  assert.equal(clean["rimora.prompt_hash"], "abc123");
});

test("bounded families pass: usage, agent, token_count, breaker prefixes", () => {
  const clean = sanitizeSpanAttributes({
    "gen_ai.usage.cache_read.input_tokens": 3,
    "gen_ai.agent.id": "agent-7",
    "llm.token_count.prompt": 9,
    "rimora.breaker.state": "closed",
  });
  assert.deepEqual(Object.keys(clean).sort(), [
    "gen_ai.agent.id",
    "gen_ai.usage.cache_read.input_tokens",
    "llm.token_count.prompt",
    "rimora.breaker.state",
  ]);
});

test("values are bounded and hostile values dropped", () => {
  const long = "x".repeat(300);
  const clean = sanitizeSpanAttributes({
    "gen_ai.request.model": long,
    "gen_ai.provider.name": "badvalue",
    "gen_ai.usage.input_tokens": Number.NaN,
    "gen_ai.operation.name": ["chat", {}, "tool", null, 4, "a", "b", "c", "d", "e", "f", "g"],
  });
  assert.equal(clean["gen_ai.request.model"].length, 256);
  assert.equal("gen_ai.provider.name" in clean, false);
  assert.equal("gen_ai.usage.input_tokens" in clean, false);
  // Arrays are capped at 8 entries first, then non-scalars are filtered out.
  assert.deepEqual(clean["gen_ai.operation.name"], ["chat", "tool", 4, "a", "b", "c"]);
});

test("entry cap and key bounds stop batch bloat", () => {
  const many = {};
  for (let i = 0; i < 100; i++) many[`gen_ai.usage.k${i}`] = i;
  many["gen_ai.usage." + "y".repeat(200)] = 1; // key over 120 chars
  const clean = sanitizeSpanAttributes(many);
  assert.equal(Object.keys(clean).length, 64);
  assert.ok(Object.keys(clean).every((key) => key.length <= 120));
});

test("attributesCarryContent flags content keys but exempts hashes", () => {
  assert.equal(attributesCarryContent({ "gen_ai.prompt": "x" }), true);
  assert.equal(attributesCarryContent({ "llm.completion": "x" }), true);
  assert.equal(attributesCarryContent({ "rimora.prompt_hash": "abc" }), false);
  assert.equal(attributesCarryContent({ "rimora.response_hash": "abc", "gen_ai.request.model": "m" }), false);
});
