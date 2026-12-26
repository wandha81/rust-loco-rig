import assert from "node:assert/strict";
import { test } from "node:test";
import { estimateCost, ESTIMATE_METHOD } from "@/features/delivery/domain/cost-estimate";

/**
 * The delivery-domain cost estimator, extracted verbatim in WP2. Pure integer
 * arithmetic: known usage prices exactly (half-up per million), anything
 * missing or unsafe is an explicit `unknown`, never a guess.
 */

const pricing = { id: 9, inputPerMillionMinor: 250, outputPerMillionMinor: 300, currency: "USD" };

test("known provider usage prices input and output per million", () => {
  const estimate = estimateCost({
    usageSource: "provider", inputTokens: 1_000_000, outputTokens: 500_000, pricing,
  });
  assert.deepEqual(estimate, {
    kind: "known", amountMinor: 250 + 150, currency: "USD",
    method: ESTIMATE_METHOD, confidence: "provider-usage-staff-pricing", pricingId: 9,
  });
});

test("per-million products round half-up in integer arithmetic", () => {
  const half = estimateCost({
    usageSource: "provider", inputTokens: 1, outputTokens: 0,
    pricing: { ...pricing, inputPerMillionMinor: 500_000, outputPerMillionMinor: 0 },
  });
  assert.equal(half.kind, "known");
  assert.equal(half.amountMinor, 1);

  const below = estimateCost({
    usageSource: "provider", inputTokens: 1, outputTokens: 0,
    pricing: { ...pricing, inputPerMillionMinor: 499_999, outputPerMillionMinor: 0 },
  });
  assert.equal(below.amountMinor, 0);
});

test("missing usage is unknown, never estimated", () => {
  for (const input of [
    { usageSource: "local", inputTokens: 5, outputTokens: 5, pricing },
    { usageSource: "provider", inputTokens: null, outputTokens: 5, pricing },
    { usageSource: "provider", inputTokens: 5, outputTokens: null, pricing },
    { usageSource: "provider", inputTokens: -1, outputTokens: 5, pricing },
    { usageSource: "provider", inputTokens: 1.5, outputTokens: 5, pricing },
  ]) {
    assert.deepEqual(estimateCost(input), { kind: "unknown", method: ESTIMATE_METHOD, reason: "usage_missing" });
  }
});

test("absent pricing carries the caller's stated reason", () => {
  const base = { usageSource: "provider", inputTokens: 10, outputTokens: 10, pricing: null };
  assert.equal(estimateCost(base).reason, "pricing_absent");
  assert.equal(estimateCost({ ...base, pricingStatus: "expired" }).reason, "pricing_expired");
  assert.equal(estimateCost({ ...base, pricingStatus: "not_yet_active" }).reason, "pricing_not_yet_active");
});

test("unsafe scale is unknown rather than a rounded guess", () => {
  const estimate = estimateCost({
    usageSource: "provider", inputTokens: 1_000_000_000, outputTokens: 0,
    pricing: { ...pricing, inputPerMillionMinor: 1_000_000_000 },
  });
  assert.deepEqual(estimate, { kind: "unknown", method: ESTIMATE_METHOD, reason: "scale" });
});
