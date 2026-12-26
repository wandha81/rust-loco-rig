import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { proxy } from "../../../src/proxy.ts";

/**
 * N1.2 — delivery mapping. Protected APIs answer unauthenticated callers with a JSON 401 (never an
 * HTML redirect to /login); page navigation keeps the redirect; public ingress is untouched.
 */
const SESSION = { cookie: "rimora-session=test-session" };

function request(path, headers = {}) {
  return new NextRequest(`https://rimora.test${path}`, { headers });
}

test("unauthenticated protected API returns a JSON 401, not a redirect", async () => {
  for (const path of ["/api/sandbox-exec/runs", "/api/tools", "/api/meetings/run-1/resume", "/api/chat"]) {
    const response = proxy(request(path));
    assert.equal(response.status, 401, `${path} must be 401`);
    assert.equal(response.headers.get("location"), null, `${path} must not redirect`);
    assert.match(response.headers.get("content-type") ?? "", /application\/json/, `${path} must be JSON`);
    assert.deepEqual(await response.json(), { error: "unauthorized" });
  }
});

test("unauthenticated page navigation still redirects to login with a path-only next", () => {
  const response = proxy(request("/tools?approval=secret"));
  assert.equal(response.status, 307);
  const location = new URL(response.headers.get("location"));
  assert.equal(location.pathname, "/login");
  assert.equal(location.searchParams.get("next"), "/tools");
  assert.equal(location.searchParams.has("approval"), false, "query strings must not travel in next");
});

test("authenticated API requests pass through", () => {
  const response = proxy(request("/api/tools", SESSION));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("location"), null);
});

test("public and self-authenticating API paths are not turned into 401s", () => {
  for (const path of ["/api/health", "/api/ready", "/api/mcp/rimora", "/api/notify/email", "/api/otel/v1/traces", "/api/employee/presence"]) {
    const response = proxy(request(path));
    assert.notEqual(response.status, 401, `${path} is public and must not be 401`);
    assert.equal(response.status, 200, `${path} must pass through`);
  }
});
