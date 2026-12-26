import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/**
 * N5.3 / N5.4 — ops surface pins.
 * N5.3: the app has a 404 page; it is a server component with no client-side console logging.
 * N5.4: demo mode is visible: the staff layout derives it from the access probe and the shell
 * renders the demo banner from it.
 */
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("app has a server-rendered 404 page with no console logging", () => {
  const source = read("src/app/not-found.tsx");
  assert.doesNotMatch(source, /"use client"/);
  assert.doesNotMatch(source, /console\./);
  assert.match(source, /export default function NotFound/);
});

test("the staff layout derives demo mode from the access probe", () => {
  assert.match(read("src/app/(staff)/layout.tsx"), /demoMode=\{access\.mode === "demo"\}/);
});

test("the app shell renders the demo banner from the demoMode prop", () => {
  assert.match(read("src/components/layout/AppShell.tsx"), /\{demoMode && \(/);
});
