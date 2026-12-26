import assert from "node:assert/strict";
import { test } from "node:test";
import { createProject } from "@/features/projects/application/creation";
import { isActiveProjectCodeConflict, normalizeProjectCode } from "@/features/projects/domain/project-policy";

/**
 * WP2 active-code rules at the application boundary: normalized comparison,
 * the snapshot precheck, and translation of the database partial-unique-index
 * violation (the concurrent-creation race) back into the duplicate refusal.
 * The SQL-level uniqueness itself is covered by the scratch-DB integration test.
 */

test("normalizeProjectCode trims and upper-cases", () => {
  assert.equal(normalizeProjectCode("  alpha-1 "), "ALPHA-1");
  assert.equal(normalizeProjectCode("Beta"), "BETA");
});

test("isActiveProjectCodeConflict recognizes index and wrapped unique errors only", () => {
  assert.equal(isActiveProjectCodeConflict(new Error("UNIQUE constraint failed: index 'projects_active_code_idx'")), true);
  const wrapped = new Error("Failed query: insert into projects ...");
  wrapped.cause = new Error("UNIQUE constraint failed: index 'projects_active_code_idx'");
  assert.equal(isActiveProjectCodeConflict(wrapped), true);
  assert.equal(isActiveProjectCodeConflict(new Error("UNIQUE constraint failed: projects.code")), true);
  assert.equal(isActiveProjectCodeConflict(new Error("UNIQUE constraint failed: tasks.project_id")), false);
  assert.equal(isActiveProjectCodeConflict(new Error("connection refused")), false);
  assert.equal(isActiveProjectCodeConflict("projects_active_code_idx"), false);
  assert.equal(isActiveProjectCodeConflict(null), false);
});

function fakeDeps({ projects = [], transactionError = null, queued = true } = {}) {
  const calls = [];
  const deps = {
    context: async () => ({
      role: "cto",
      bot: { id: 7, name: "Helper" },
      workspace: { agents: [], projects },
    }),
    repo: {
      workflow: async (id) => ({ id }),
      defaultWorkflow: async () => null,
      transaction: async (open) => {
        if (transactionError) throw transactionError;
        return open({
          project: async (input) => { calls.push(["project", input]); return 42; },
          phases: async (rows) => { calls.push(["phases", rows]); },
          created: async (row) => { calls.push(["created", row]); },
        });
      },
    },
    phases: [
      { key: "planning", position: 1 },
      { key: "analysis", position: 2 },
    ],
    now: () => new Date("2026-12-24T00:00:00Z"),
    queue: async (input) => { calls.push(["queue", input]); return { queued }; },
    queueFailed: (reason) => { calls.push(["queueFailed", reason]); },
  };
  return { deps, calls };
}

const opening = {
  code: "ALPHA",
  name: "Alpha",
  summary: "",
  leadId: null,
  startDate: "2026-12-24",
  dueDate: "2027-01-24",
  standupMin: 570,
  priorityLevel: 3,
  kind: "feature",
  managementStyle: "agile",
  delegationWorkflowId: 5,
};

test("createProject refuses a snapshot duplicate case-insensitively without writing", async () => {
  const { deps, calls } = fakeDeps({ projects: [{ code: "alpha", archivedAt: null }] });
  const result = await createProject({ ...opening, deliveryMode: "NEW" }, deps);
  assert.equal(result.ok, false);
  assert.equal(result.error, "That project code is already in use.");
  assert.equal(result.fields.code, "Pick another code.");
  assert.deepEqual(calls, []);
});

test("createProject allows reusing an archived project's code", async () => {
  const { deps } = fakeDeps({ projects: [{ code: "ALPHA", archivedAt: "2026-01-01T00:00:00.000Z" }] });
  const result = await createProject({ ...opening, deliveryMode: "NEW" }, deps);
  assert.equal(result.ok, true);
  assert.equal(result.data.id, 42);
});

test("createProject persists deliveryMode on the project row input, defaulting to NEW", async () => {
  const explicit = fakeDeps();
  const r1 = await createProject({ ...opening, deliveryMode: "BUG_FIX" }, explicit.deps);
  assert.equal(r1.ok, true);
  assert.equal(explicit.calls.find(([kind]) => kind === "project")[1].deliveryMode, "BUG_FIX");
  assert.equal(explicit.calls.find(([kind]) => kind === "queue")[1].deliveryMode, "BUG_FIX");

  const defaulted = fakeDeps();
  const r2 = await createProject({ ...opening }, defaulted.deps);
  assert.equal(r2.ok, true);
  assert.equal(defaulted.calls.find(([kind]) => kind === "project")[1].deliveryMode, "NEW");
});

test("createProject translates a database active-code conflict into the duplicate refusal", async () => {
  const conflict = new Error("Failed query: insert into \"projects\" ...");
  conflict.cause = new Error("UNIQUE constraint failed: index 'projects_active_code_idx'");
  const { deps, calls } = fakeDeps({ transactionError: conflict });
  const result = await createProject({ ...opening, deliveryMode: "ENHANCEMENT" }, deps);
  assert.equal(result.ok, false);
  assert.equal(result.error, "That project code is already in use.");
  assert.equal(result.fields.code, "Pick another code.");
  // No queue attempt after a rolled-back creation.
  assert.equal(calls.some(([kind]) => kind === "queue"), false);
});

test("createProject rethrows non-conflict persistence failures", async () => {
  const { deps } = fakeDeps({ transactionError: new Error("disk I/O error") });
  await assert.rejects(() => createProject({ ...opening, deliveryMode: "NEW" }, deps), /disk I\/O error/);
});

test("createProject queue failure never rolls back creation", async () => {
  const { deps, calls } = fakeDeps();
  deps.queue = async () => { throw new Error("queue down"); };
  const result = await createProject({ ...opening, deliveryMode: "NEW" }, deps);
  assert.equal(result.ok, true);
  assert.equal(result.data.queued, false);
  assert.deepEqual(calls.filter(([kind]) => kind === "queueFailed").map(([, reason]) => reason), ["Error"]);
});
