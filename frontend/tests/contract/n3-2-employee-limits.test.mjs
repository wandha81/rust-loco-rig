import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/** N3.2 — the employee mutation routes use the durable limiter; no process-local hit maps remain. */
const read = (relative) => readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");
const ROUTES = [
  "src/app/api/employee/presence/route.ts",
  "src/app/api/employee/smart-workstation/fallback/route.ts",
  "src/app/api/employee/smart-workstation/swarm/route.ts",
];

for (const route of ROUTES) {
  test(`${route} limits through the durable identity slot`, () => {
    const source = read(route);
    assert.match(source, /takeRateLimitSlot/);
    assert.match(source, /from "@\/features\/identity"/);
    assert.doesNotMatch(source, /new Map<number, number\[\]>/, "no process-local hit map may remain");
  });
}
