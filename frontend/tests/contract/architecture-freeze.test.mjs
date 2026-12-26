import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileLines, routeFunctionLines } from "../../scripts/architecture/legacy-sizes.mjs";

/**
 * Architecture freeze guard (pre-merge documentation package, 2026-12-25).
 *
 * The clean-code migration closed with both ratchets at zero. These tests pin that state
 * mechanically so a future change request cannot silently re-baseline violations, raise size
 * budgets, weaken the cruiser rule set, or drop the production OTel dependencies — the exact
 * regressions AGENTS.md §1 forbids. Loosening any assertion here requires renegotiating AGENTS.md.
 */
const read = (relative) => readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");
const exists = (relative) => existsSync(new URL(`../../${relative}`, import.meta.url));

test("freeze: legacy dependency baseline stays completely empty", () => {
  const edges = JSON.parse(read("scripts/architecture/legacy-edges.json"));
  assert.ok(Object.keys(edges).length > 0, "baseline file must still enumerate the rule set");
  for (const [rule, sources] of Object.entries(edges)) {
    assert.deepEqual(sources, {}, `${rule} must stay empty — fix the design, not the baseline (AGENTS.md §1)`);
  }
});

test("freeze: legacy size ceilings stay completely empty", () => {
  assert.deepEqual(fileLines, {}, "fileLines must stay empty — extract instead of ceiling (AGENTS.md §1)");
  assert.deepEqual(routeFunctionLines, {}, "routeFunctionLines must stay empty — extract instead of ceiling (AGENTS.md §1)");
});

test("freeze: cruiser rule set stays intact (no rule deleted or renamed away)", () => {
  const cruiser = read(".dependency-cruiser.cjs");
  for (const rule of [
    "unresolved",
    "no-circular",
    "platform-not-up",
    "features-not-up",
    "db-boundary",
    "business-no-node",
    "business-no-framework",
    "shared-pure",
    "domain-pure",
    "application-ports-only",
    "ui-no-infrastructure",
    "feature-isolation",
    "ai-public-use-cases",
  ]) {
    assert.ok(cruiser.includes(`"${rule}"`), `${rule} rule must remain in .dependency-cruiser.cjs`);
  }
});

test("freeze: ESLint size budgets stay at their final values", () => {
  const eslint = read("eslint.config.mjs");
  for (const budget of ['["error", 400]', '["error", 300]', '["error", 250]', '"max-lines-per-function": ["error", 80]']) {
    assert.ok(eslint.includes(budget), `budget ${budget} must remain in eslint.config.mjs (AGENTS.md §1)`);
  }
});

test("freeze: runtime OTel packages stay in production dependencies", () => {
  const pkg = JSON.parse(read("package.json"));
  for (const name of ["@opentelemetry/sdk-trace-base", "@opentelemetry/sdk-trace-node"]) {
    assert.ok(pkg.dependencies?.[name], `${name} must be a runtime dependency`);
    assert.ok(!pkg.devDependencies?.[name], `${name} must not move back to devDependencies`);
  }
});

test("freeze: retired trees stay deleted; guardrail docs stay present", () => {
  assert.ok(!exists("src/lib"), "src/lib must stay deleted");
  assert.ok(!exists("src/db"), "src/db must stay deleted");
  for (const doc of [
    "AGENTS.md",
    "README.md",
    "docs/AI_CONTEXT.md",
    "docs/change-requests/20261224T000000Z-clean-code-architecture-migration-ledger.md",
    "docs/reviews/2026-12-25-next-implementation-backlog.md",
  ]) {
    assert.ok(exists(doc), `${doc} must exist`);
  }
  const agents = read("AGENTS.md");
  assert.ok(agents.includes("legacy-edges.json"), "AGENTS.md must keep naming the frozen baseline");
  assert.ok(agents.includes("Never add a baseline entry"), "AGENTS.md must keep the no-new-baseline rule");
});
