import assert from "node:assert/strict";
import { test } from "node:test";
import { changeWorkspacePassword, AUTH_SESSION_FAULT } from "../../../../src/features/identity/application/auth.ts";

/**
 * N1.1 — the application decides the current-session continuity: after a successful rotation the
 * caller gets a fresh session (the old cookie id is already revoked by the infrastructure), and a
 * failed rotation never issues one.
 */
function ports(overrides = {}) {
  const calls = [];
  const base = {
    disabled: () => false,
    session: async () => ({ userId: 1 }),
    changePassword: async (input) => {
      calls.push(["changePassword", input.userId]);
      return { ok: true };
    },
    createSession: async (userId) => {
      calls.push(["createSession", userId]);
    },
    revalidate: () => calls.push(["revalidate"]),
    nextPath: () => "/",
    redirect: (path) => ({ redirectedTo: path }),
    calls,
    ...overrides,
  };
  return base;
}

const form = { currentPassword: "old", newPassword: "new", confirmPassword: "new", next: "/" };

test("successful rotation revokes (inside changePassword) and then issues a fresh session for the same account", async () => {
  const p = ports();
  const result = await changeWorkspacePassword(form, p);
  assert.deepEqual(result, { redirectedTo: "/" });
  assert.deepEqual(p.calls.map((c) => c[0]), ["changePassword", "createSession", "revalidate"]);
  assert.deepEqual(p.calls[1], ["createSession", 1]);
});

test("a refused rotation issues no new session", async () => {
  const p = ports({ changePassword: async () => ({ ok: false, error: "refused" }) });
  const result = await changeWorkspacePassword(form, p);
  assert.deepEqual(result, { error: "refused" });
  assert.equal(p.calls.some((c) => c[0] === "createSession"), false);
});

test("a fault while issuing the fresh session is reported without a redirect", async () => {
  const p = ports({ createSession: async () => { throw new Error("db down"); } });
  const result = await changeWorkspacePassword(form, p);
  assert.deepEqual(result, { error: AUTH_SESSION_FAULT });
});
