import assert from "node:assert/strict";
import { test } from "node:test";
import {
  openTelemetrySpanAdapter,
  storedSpansToOtlpJson,
} from "@/features/telemetry/domain/span-adapter";

/**
 * WP3: the pure OTLP span adapter now lives in the telemetry domain.
 * Stored rows become a depth-ordered view tree carrying the GenAI usage
 * and RIMORA cost attributes the cockpit renders.
 */

const row = (spanId, parentSpanId, startedAtMs, attributes = {}) => ({
  traceId: "trace-1",
  spanId,
  parentSpanId,
  name: `span-${spanId}`,
  kind: "internal",
  startNs: String(BigInt(startedAtMs) * 1_000_000n),
  endNs: String(BigInt(startedAtMs + 5) * 1_000_000n),
  startedAtMs,
  statusCode: "ok",
  attributes,
});

test("stored spans build a depth-ordered tree regardless of input order", () => {
  const tree = openTelemetrySpanAdapter.convertStoredSpansToTree([
    row("c", "b", 30),
    row("a", null, 10),
    row("b", "a", 20),
    row("a2", "a", 15),
  ]);
  assert.equal(tree.length, 1);
  const root = tree[0];
  assert.equal(root.spanId, "a");
  assert.equal(root.depth, 0);
  // Children sorted by start time.
  assert.deepEqual(root.children.map((child) => child.spanId), ["a2", "b"]);
  assert.equal(root.children[1].children[0].spanId, "c");
  assert.equal(root.children[1].children[0].depth, 2);
  assert.equal(root.durationMs, 5);
});

test("usage and RIMORA cost attributes are lifted onto the view span", () => {
  const [span] = openTelemetrySpanAdapter.convertStoredSpansToTree([
    row("s1", null, 10, {
      "gen_ai.usage.input_tokens": 120,
      "gen_ai.usage.output_tokens": 45,
      "rimora.cost_minor": 33,
      "rimora.cost_usd": 0.000033,
      "gen_ai.request.model": "demo-model",
      "rimora.phase": "coding",
    }),
  ]);
  assert.equal(span.inputTokens, 120);
  assert.equal(span.outputTokens, 45);
  assert.equal(span.costMinor, 33);
  assert.equal(span.costUsd, 0.000033);
  assert.equal(span.model, "demo-model");
  assert.equal(span.phase, "coding");
});

test("raw OTLP/JSON converts leaf values and rebuilds the tree", () => {
  const tree = openTelemetrySpanAdapter.convertRawDocumentsToSpans({
    resourceSpans: [{
      scopeSpans: [{
        spans: [
          {
            traceId: "t", spanId: "root", parentSpanId: "", name: "chat",
            startTimeUnixNano: "1000000", endTimeUnixNano: "6000000",
            attributes: [
              { key: "gen_ai.usage.input_tokens", value: { intValue: "7" } },
              { key: "gen_ai.request.model", value: { stringValue: "m1" } },
              { key: "flags", value: { arrayValue: { values: [{ boolValue: true }, { intValue: "2" }] } } },
            ],
          },
          {
            traceId: "t", spanId: "leaf", parentSpanId: "root", name: "llm",
            startTimeUnixNano: "2000000", endTimeUnixNano: "3000000", attributes: [],
          },
        ],
      }],
    }],
  });
  assert.equal(tree.length, 1);
  assert.equal(tree[0].inputTokens, 7);
  assert.equal(tree[0].model, "m1");
  assert.deepEqual(tree[0].attributes.flags, [true, 2]);
  assert.equal(tree[0].children[0].spanId, "leaf");
  assert.equal(tree[0].durationMs, 5);
});

test("storedSpansToOtlpJson encodes integers as OTLP int64 strings (round-trip)", () => {
  const json = storedSpansToOtlpJson([
    row("s1", null, 10, { n: 42, f: 1.5, s: "x", b: true, arr: [1, "y"] }),
  ]);
  const attrs = Object.fromEntries(
    json.resourceSpans[0].scopeSpans[0].spans[0].attributes.map((entry) => [entry.key, entry.value]),
  );
  assert.deepEqual(attrs.n, { intValue: "42" });
  assert.deepEqual(attrs.f, { doubleValue: 1.5 });
  assert.deepEqual(attrs.s, { stringValue: "x" });
  assert.deepEqual(attrs.b, { boolValue: true });
  assert.deepEqual(attrs.arr, { arrayValue: { values: [{ intValue: "1" }, { stringValue: "y" }] } });

  const back = openTelemetrySpanAdapter.convertRawDocumentsToSpans(json);
  assert.equal(back[0].spanId, "s1");
  assert.equal(back[0].attributes.n, 42);
});
