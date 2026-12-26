import assert from "node:assert/strict";
import { test } from "node:test";
import { archiveProject } from "@/features/projects/application/portfolio";

/**
 * WP2 restore rules: restoring makes a code active again, so it must refuse
 * when another live project owns the normalized code — by snapshot precheck,
 * and by translating the database partial-unique-index violation when the
 * race is lost after the snapshot was taken.
 */

const archivedAlpha = {
  id: 1, code: "ALPHA", name: "Alpha", priorityLevel: 3, kind: "feature",
  leadId: null, memberIds: [], archivedAt: "2026-01-01T00:00:00.000Z", managementStyle: "agile",
};
const liveAlpha = {
  id: 2, code: "alpha", name: "Alpha Reborn", priorityLevel: 3, kind: "feature",
  leadId: null, memberIds: [], archivedAt: null, managementStyle: "agile",
};

function fakeDeps({ projects, setArchivedAtError = null }) {
  const calls = [];
  const deps = {
    context: async () => ({
      role: "cto",
      bot: { id: 7 },
      workspace: { agents: [], projects, projectPolicy: { maxProjectsPerStaff: 5 } },
    }),
    repo: {
      setArchivedAt: async (id, date) => {
        calls.push(["setArchivedAt", id, date]);
        if (setArchivedAtError) throw setArchivedAtError;
      },
      setStyle: async () => {},
    },
    activity: async (...args) => { calls.push(["activity", ...args]); },
    now: () => new Date("2026-12-24T00:00:00Z"),
    stageCount: () => 3,
    styleLabel: () => "Agile",
  };
  return { deps, calls };
}

test("restore refuses when an active project already owns the normalized code", async () => {
  const { deps, calls } = fakeDeps({ projects: [archivedAlpha, liveAlpha] });
  const result = await archiveProject(1, true, deps);
  assert.equal(result.ok, false);
  assert.match(result.error, /already uses code alpha/);
  assert.deepEqual(calls, []);
});

test("restore translates a lost active-code race into the clash refusal", async () => {
  const conflict = new Error("Failed query: update \"projects\" ...");
  conflict.cause = new Error("UNIQUE constraint failed: index 'projects_active_code_idx'");
  const { deps, calls } = fakeDeps({ projects: [archivedAlpha], setArchivedAtError: conflict });
  const result = await archiveProject(1, true, deps);
  assert.equal(result.ok, false);
  assert.match(result.error, /now uses code ALPHA/);
  // No activity row is written for a refused restore.
  assert.equal(calls.some(([kind]) => kind === "activity"), false);
});

test("restore succeeds when no active project owns the code", async () => {
  const { deps, calls } = fakeDeps({ projects: [archivedAlpha] });
  const result = await archiveProject(1, true, deps);
  assert.equal(result.ok, true);
  assert.deepEqual(calls[0], ["setArchivedAt", 1, null]);
  assert.equal(calls[1][0], "activity");
  assert.equal(calls[1][3], "restored");
});

test("archive still stamps and logs the project", async () => {
  const live = { ...archivedAlpha, id: 3, code: "GAMMA", archivedAt: null };
  const { deps, calls } = fakeDeps({ projects: [live] });
  const result = await archiveProject(3, false, deps);
  assert.equal(result.ok, true);
  assert.equal(calls[0][0], "setArchivedAt");
  assert.ok(calls[0][2] instanceof Date);
  assert.equal(calls[1][3], "archived");
});
