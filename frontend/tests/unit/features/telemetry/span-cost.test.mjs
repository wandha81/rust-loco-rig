import assert from "node:assert/strict";
import { test } from "node:test";
import { applySpanCost } from "@/features/telemetry/infrastructure/processors";
import { RIMORA_ATTR } from "@/features/telemetry/infrastructure/semconv";

/**
 * WP3 span cost attribution: the telemetry processors price spans with the
 * delivery-domain integer estimator. Known USD pricing sets minor + currency
 * + a derived USD figure; IDR pricing never gets a USD attribute; missing
 * usage/pricing leaves the span untouched (an unknown cost is honest).
 */

function usageAttrs(overrides = {}) {
  return {
    "gen_ai.provider.name": "openai",
    "gen_ai.request.model": "demo-model",
    "gen_ai.usage.input_tokens": 1_000_000,
    "gen_ai.usage.output_tokens": 500_000,
    ...overrides,
  };
}

const usdPricing = { id: 1, inputPerMillionMinor: 250, outputPerMillionMinor: 300, currency: "USD" };
const idrPricing = { id: 2, inputPerMillionMinor: 4000, outputPerMillionMinor: 6000, currency: "IDR" };

test("USD pricing stamps minor, currency, derived USD and cache flag", async () => {
  const attrs = usageAttrs({ "gen_ai.usage.cache_read.input_tokens": 10 });
  let calls = 0;
  await applySpanCost(attrs, async () => { calls += 1; return usdPricing; });
  assert.equal(calls, 1);
  assert.equal(attrs[RIMORA_ATTR.costMinor], 250 + 150);
  assert.equal(attrs[RIMORA_ATTR.costCurrency], "USD");
  assert.equal(attrs[RIMORA_ATTR.costUsd], 4); // 400 minor = $4.00 exactly
  assert.equal(attrs[RIMORA_ATTR.cacheHit], true);
});

test("IDR pricing stamps minor and currency but never a USD figure", async () => {
  const attrs = usageAttrs();
  await applySpanCost(attrs, async () => idrPricing);
  assert.equal(attrs[RIMORA_ATTR.costMinor], 4000 + 3000);
  assert.equal(attrs[RIMORA_ATTR.costCurrency], "IDR");
  assert.equal(RIMORA_ATTR.costUsd in attrs, false);
  assert.equal(attrs[RIMORA_ATTR.cacheHit], false);
});

test("missing pricing or usage leaves attributes untouched", async () => {
  const noPricing = usageAttrs();
  await applySpanCost(noPricing, async () => null);
  assert.equal(RIMORA_ATTR.costMinor in noPricing, false);

  let calls = 0;
  const noUsage = { "gen_ai.provider.name": "openai", "gen_ai.request.model": "demo-model" };
  await applySpanCost(noUsage, async () => { calls += 1; return usdPricing; });
  assert.equal(calls, 0);
  assert.deepEqual(Object.keys(noUsage), ["gen_ai.provider.name", "gen_ai.request.model"]);
});

test("already-priced spans are not re-priced", async () => {
  const attrs = usageAttrs({ [RIMORA_ATTR.costMinor]: 7 });
  let calls = 0;
  await applySpanCost(attrs, async () => { calls += 1; return usdPricing; });
  assert.equal(calls, 0);
  assert.equal(attrs[RIMORA_ATTR.costMinor], 7);
});
