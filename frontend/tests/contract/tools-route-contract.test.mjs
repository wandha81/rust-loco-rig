import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { test } from "node:test";

/**
 * Dependency-free route-contract checks (WP1): the CEO tools launcher must call the
 * existing POST /api/tools handler — no invented /api/tools/run route — and the chat
 * routes must stay thin adapters over the feature server composition.
 */
const read = (relative) => readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");

test("CEO tools launcher posts to the existing /api/tools handler", () => {
  // WP4 slice 4b: the launcher is tooling-owned UI now; the contract is unchanged.
  // WP4 slice 4aw: the run logic lives in the launcher hook; the contract is unchanged.
  const launcher = read("src/features/tooling/ui/use-tools-launcher.ts");
  assert.ok(launcher.includes('fetch("/api/tools",'), "launcher POST must target /api/tools");
  assert.ok(!launcher.includes("/api/tools/run"), "launcher must not invent /api/tools/run");
});

test("the /api/tools route exposes GET and POST handlers", () => {
  assert.ok(existsSync(new URL("../../src/app/api/tools/route.ts", import.meta.url)));
  const route = read("src/app/api/tools/route.ts");
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function POST/);
});

test("staff and employee chat routes are thin adapters", () => {
  for (const [routePath, serverModule] of [
    ["src/app/api/chat/route.ts", "@/features/chat/server/chat-api"],
    ["src/app/api/employee/chat/route.ts", "@/features/employee/server/chat-api"],
  ]) {
    const route = read(routePath);
    assert.ok(route.includes(serverModule), `${routePath} must delegate to ${serverModule}`);
    assert.ok(route.split("\n").length <= 20, `${routePath} must stay a thin adapter`);
    assert.ok(!route.includes("@/lib/chat-sessions"), `${routePath} must not use the legacy session library`);
    assert.ok(!route.includes("drizzle-orm"), `${routePath} must not touch persistence directly`);
  }
});

test("staff chat composition uses the scoped feature repository, not the legacy library", () => {
  const api = read("src/features/chat/server/chat-api.ts");
  assert.ok(!api.includes("@/lib/chat-sessions"), "staff chat-api must not import the legacy session library");
  assert.ok(api.includes("staffChatSessionRepository") || api.includes("infrastructure/chat-sessions"));
});
