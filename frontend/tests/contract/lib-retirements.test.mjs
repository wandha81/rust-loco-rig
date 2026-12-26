import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

/**
 * WP6 retirement guards: every retired legacy forwarder stays deleted and its canonical
 * destination stays the only import path (zero remaining callers). Each WP6 slice appends
 * its retirements here; a failure means a caller crept back to the legacy path.
 */
const repoFile = (relative) => readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");
const exists = (relative) => existsSync(new URL(`../../${relative}`, import.meta.url));

function sourceTree() {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(new URL(`../../${dir}`, import.meta.url), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (/\.(ts|tsx)$/.test(entry.name)) files.push(rel);
    }
  };
  walk("src");
  return files;
}

function assertNoLegacyImport(specifier, why) {
  for (const file of sourceTree()) {
    const source = repoFile(file);
    assert.ok(!source.includes(`from "${specifier}"`), `${file} must not import ${specifier} (${why})`);
    assert.ok(!source.includes(`from '${specifier}'`), `${file} must not import ${specifier} (${why})`);
  }
}

test("slice 6a: request-body lives in platform/http; the constant-time forwarder stays deleted", () => {
  assert.ok(exists("src/platform/http/request-body.ts"), "platform/http/request-body must carry the bounded body reader");
  assert.ok(!exists("src/lib/request-body.ts"), "lib/request-body must stay moved to platform/http");
  assert.ok(!exists("src/lib/constant-time.ts"), "the constant-time forwarder must stay deleted (zero callers)");
  assertNoLegacyImport("@/lib/request-body", "canonical home is @/platform/http/request-body");
  assertNoLegacyImport("@/lib/constant-time", "canonical home is @/platform/auth/constant-time");
});

test("slice 6b: provider vocabulary lives in shared/model; lib/ai, opencode, rate-limit, guest-gate, employee forwarders stay deleted", () => {
  assert.ok(exists("src/shared/model.ts"), "shared/model is the canonical provider vocabulary home");
  assert.ok(repoFile("src/shared/model.ts").includes("OPENCODE_PAYG_PRESET_MODELS"), "preset models must live in shared/model");
  assert.ok(exists("src/platform/ai/provider-endpoints.ts"), "endpoint resolution stays in platform/ai");
  for (const retired of [
    "src/lib/ai.ts",
    "src/lib/opencode-models.ts",
    "src/lib/rate-limit.ts",
    "src/lib/guest-gate.ts",
    "src/lib/employee",
  ]) {
    assert.ok(!exists(retired), `${retired} must stay retired`);
  }
  assertNoLegacyImport("@/lib/ai", "canonical home is @/ai/model/gateway");
  assertNoLegacyImport("@/lib/opencode-models", "canonical home is @/shared/model");
  assertNoLegacyImport("@/lib/rate-limit", "canonical home is @/features/identity/infrastructure/rate-limit");
  assertNoLegacyImport("@/lib/guest-gate", "canonical home is @/features/identity/domain/guest-gate or @/shared/guest-gate");
  assertNoLegacyImport("@/lib/employee/", "canonical homes are under @/features/employee");
});

test("slice 6c: lib/tooling/contracts forwarder stays deleted; callers use @/ai/tools/contracts", () => {
  assert.ok(!exists("src/lib/tooling/contracts.ts"), "the lib/tooling/contracts forwarder must stay deleted");
  assert.ok(exists("src/ai/tools/contracts.ts"), "the canonical tool contracts module must exist");
  assertNoLegacyImport("@/lib/tooling/contracts", "canonical home is @/ai/tools/contracts (features/tooling/domain split lands with the tooling family)");
});

test("slice 6d: theme lives in components/layout; lib/theme stays deleted", () => {
  assert.ok(exists("src/components/layout/theme.ts"), "components/layout/theme must carry the theme helpers");
  assert.ok(!exists("src/lib/theme.ts"), "lib/theme must stay moved to components/layout");
  assertNoLegacyImport("@/lib/theme", "canonical home is @/components/layout/theme");
});

test("slice 6e: meetings family lives in features/meetings; all ten lib/meeting* modules stay retired", () => {
  for (const retired of [
    "src/lib/meetings.ts",
    "src/lib/meeting-runs.ts",
    "src/lib/meeting-worker.ts",
    "src/lib/meeting-runtime.ts",
    "src/lib/meeting-worker-pool.ts",
    "src/lib/meeting-worker-config.ts",
    "src/lib/meeting-caller.ts",
    "src/lib/meeting-caller-view.ts",
    "src/lib/meeting-hitl.ts",
    "src/lib/meeting-runtime-format.ts",
  ]) {
    assert.ok(!exists(retired), `${retired} must stay retired`);
  }
  for (const home of [
    "src/features/meetings/domain/meeting.ts",
    "src/features/meetings/domain/runtime.ts",
    "src/features/meetings/application/caller.ts",
    "src/features/meetings/infrastructure/meetings.ts",
    "src/features/meetings/infrastructure/runtime-store.ts",
    "src/features/meetings/infrastructure/runtime.ts",
    "src/features/meetings/infrastructure/worker.ts",
    "src/features/meetings/infrastructure/worker-pool.ts",
    "src/features/meetings/infrastructure/worker-config.ts",
    "src/features/meetings/infrastructure/caller.ts",
    "src/features/meetings/infrastructure/caller-view.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry the meetings family`);
  }
  for (const specifier of [
    "@/lib/meetings",
    "@/lib/meeting-runs",
    "@/lib/meeting-worker",
    "@/lib/meeting-runtime",
    "@/lib/meeting-worker-pool",
    "@/lib/meeting-worker-config",
    "@/lib/meeting-caller",
    "@/lib/meeting-caller-view",
    "@/lib/meeting-hitl",
    "@/lib/meeting-runtime-format",
  ]) {
    assertNoLegacyImport(specifier, "canonical homes are under @/features/meetings (domain/application/infrastructure) and @/shared/meeting");
  }
  // Relative forms of the legacy paths (only ever used from inside src/lib) and the
  // dynamic-import form used by the worker entrypoint must not creep back either.
  for (const file of sourceTree()) {
    const source = repoFile(file);
    assert.ok(!source.includes('import("@/lib/meeting'), `${file} must not dynamically import a legacy meeting path`);
    if (!file.startsWith("src/lib/")) continue;
    for (const legacy of ['from "./meeting', 'from "../meeting', 'from "../../meeting']) {
      assert.ok(!source.includes(legacy), `${file} must not reference legacy meeting path via ${legacy}`);
    }
  }
});

test("slice 6f: projects family lives in features/projects; lib project/sprint modules stay retired", () => {
  for (const retired of [
    "src/lib/projects.ts",
    "src/lib/sprint.ts",
    "src/lib/sprint-record.ts",
    "src/lib/project-create.ts",
    "src/lib/project-handoff.ts",
  ]) {
    assert.ok(!exists(retired), `${retired} must stay retired`);
  }
  assert.ok(exists("src/features/projects/domain/project.ts"), "domain/project must carry the project maths");
  assert.ok(exists("src/features/projects/domain/sprint.ts"), "domain/sprint must carry the sprint arithmetic");
  assert.ok(exists("src/features/projects/infrastructure/sprint-record.ts"), "infrastructure/sprint-record must carry the snapshot writer");
  assert.ok(repoFile("src/features/projects/domain/creation.ts").includes("normalizeProjectCreateQuery"), "domain/creation must carry the chat-to-form hand-off (merged from lib/project-create)");
  assert.ok(repoFile("src/features/projects/domain/project-policy.ts").includes("phaseHandoff"), "domain/project-policy must carry the phase handoff copy (merged from lib/project-handoff)");
  for (const specifier of [
    "@/lib/projects",
    "@/lib/sprint",
    "@/lib/sprint-record",
    "@/lib/project-create",
    "@/lib/project-handoff",
  ]) {
    assertNoLegacyImport(specifier, "canonical homes are under @/features/projects (domain/infrastructure) or its barrel");
  }
  for (const file of sourceTree()) {
    const source = repoFile(file);
    assert.ok(!source.includes('import("@/lib/sprint'), `${file} must not dynamically import a legacy sprint path`);
    if (!file.startsWith("src/lib/")) continue;
    for (const legacy of ['from "./projects"', 'from "./sprint"', 'from "./sprint-record"', 'from "./project-create"', 'from "./project-handoff"']) {
      assert.ok(!source.includes(legacy), `${file} must not reference a legacy projects path via ${legacy}`);
    }
  }
});

test("slice 6g: knowledge/workflows families live in their features; lib contexts/skills/workflow modules stay retired", () => {
  for (const retired of [
    "src/lib/contexts.ts",
    "src/lib/skills.ts",
    "src/lib/skills-storage.ts",
    "src/lib/skill-records.ts",
    "src/lib/workflows.ts",
    "src/lib/workflow-templates.ts",
    "src/lib/workflow-template-unified.ts",
  ]) {
    assert.ok(!exists(retired), `${retired} must stay retired`);
  }
  for (const home of [
    "src/features/knowledge/domain/context.ts",
    "src/features/knowledge/domain/skill.ts",
    "src/features/knowledge/infrastructure/skills-storage.ts",
    "src/features/knowledge/infrastructure/skills.ts",
    "src/features/workflows/domain/template.ts",
    "src/features/workflows/domain/template-unified.ts",
    "src/features/workflows/infrastructure/definitions.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its family`);
  }
  assert.ok(repoFile("src/features/knowledge/application/contexts.ts").includes("composeSharedContext"), "application/contexts must carry context composition (split from lib/contexts)");
  assert.ok(repoFile("src/features/knowledge/infrastructure/skills.ts").includes("saveSkillRecord"), "infrastructure/skills must carry the record writer (absorbed from lib/skill-records)");
  assert.ok(repoFile("src/features/workflows/infrastructure/definitions.ts").includes("listWorkflows"), "infrastructure/definitions must carry workflow persistence (absorbed from lib/workflows)");
  for (const specifier of [
    "@/lib/contexts",
    "@/lib/skills",
    "@/lib/skills-storage",
    "@/lib/skill-records",
    "@/lib/workflows",
    "@/lib/workflow-templates",
    "@/lib/workflow-template-unified",
  ]) {
    assertNoLegacyImport(specifier, "canonical homes are under @/features/knowledge or @/features/workflows (or their barrels)");
  }
  assert.ok(!repoFile("scripts/skills-sync.mjs").includes("@/lib/skills"), "scripts/skills-sync must import the knowledge barrel, not lib/skills");
  for (const file of sourceTree()) {
    const source = repoFile(file);
    for (const legacy of ['import("@/lib/contexts', 'import("@/lib/skills', 'import("@/lib/workflow']) {
      assert.ok(!source.includes(legacy), `${file} must not dynamically import a legacy knowledge/workflows path`);
    }
    if (!file.startsWith("src/lib/")) continue;
    for (const legacy of ['from "./contexts"', 'from "./skills"', 'from "./skills-storage"', 'from "./skill-records"', 'from "./workflows"', 'from "./workflow-templates"', 'from "./workflow-template-unified"']) {
      assert.ok(!source.includes(legacy), `${file} must not reference a legacy knowledge/workflows path via ${legacy}`);
    }
  }
});

test("slice 6h: workspace/identity leaves live in their features; lib office/inbox/enterprise modules stay retired", () => {
  for (const gone of [
    "src/lib/schedule.ts",
    "src/lib/office-movement.ts",
    "src/lib/office-hours.ts",
    "src/lib/bot-collision.ts",
    "src/lib/office.ts",
    "src/lib/office-routing.ts",
    "src/lib/office-bot-motion.ts",
    "src/lib/bot-anim.ts",
    "src/lib/micro-sim.ts",
    "src/lib/inbox.ts",
    "src/lib/enterprise.ts",
    "src/lib/enterprise-validation.ts",
    "src/lib/acting-role.ts",
    "src/lib/api-guard.ts",
    "src/lib/presence.ts",
    "src/lib/visitor-log.ts",
  ]) {
    assert.ok(!exists(gone), `${gone} must stay deleted`);
  }
  for (const home of [
    "src/features/workspace/domain/schedule.ts",
    "src/features/workspace/domain/movement.ts",
    "src/features/workspace/domain/collision.ts",
    "src/features/workspace/ui/office/walk-graph.ts",
    "src/features/workspace/ui/office/routing.ts",
    "src/features/workspace/domain/clean-start-validation.ts",
    "src/features/workspace/infrastructure/clean-start.ts",
    "src/features/notifications/infrastructure/inbox.ts",
    "src/features/notifications/server/inbox-actions.ts",
    "src/features/identity/server/acting-role.ts",
    "src/features/identity/server/access.ts",
    "src/app/api/helpers/staff-access.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its family`);
  }
  assert.ok(repoFile("src/features/notifications/infrastructure/inbox.ts").includes("getInboxSummary"), "infrastructure/inbox must carry the inbox reads (absorbed from lib/inbox)");
  assert.ok(repoFile("src/features/workspace/infrastructure/clean-start.ts").includes("executeCleanEnterpriseStart"), "infrastructure/clean-start must carry the clean-start transition (absorbed from lib/enterprise)");
  assert.ok(repoFile("src/features/identity/server/access.ts").includes("staffApiAccess"), "identity/server/access must carry the API staff gate (absorbed from lib/api-guard)");
  for (const specifier of [
    "@/lib/schedule",
    "@/lib/office",
    "@/lib/office-hours",
    "@/lib/office-movement",
    "@/lib/office-routing",
    "@/lib/office-bot-motion",
    "@/lib/bot-anim",
    "@/lib/bot-collision",
    "@/lib/micro-sim",
    "@/lib/inbox",
    "@/lib/enterprise",
    "@/lib/enterprise-validation",
    "@/lib/acting-role",
    "@/lib/api-guard",
    "@/lib/presence",
    "@/lib/visitor-log",
  ]) {
    assertNoLegacyImport(specifier, "canonical homes are under @/features/workspace, @/features/notifications, or @/features/identity (or their barrels)");
  }
  for (const file of sourceTree()) {
    const source = repoFile(file);
    for (const legacy of ['import("@/lib/office', 'import("@/lib/schedule', 'import("@/lib/bot-', 'import("@/lib/micro-sim', 'import("@/lib/inbox', 'import("@/lib/enterprise', 'import("@/lib/acting-role', 'import("@/lib/api-guard']) {
      assert.ok(!source.includes(legacy), `${file} must not dynamically import a legacy workspace/identity path`);
    }
    if (!file.startsWith("src/lib/")) continue;
    for (const legacy of ['from "./schedule"', 'from "./office"', 'from "./office-hours"', 'from "./office-movement"', 'from "./office-routing"', 'from "./office-bot-motion"', 'from "./bot-anim"', 'from "./bot-collision"', 'from "./micro-sim"', 'from "./inbox"', 'from "./enterprise"', 'from "./enterprise-validation"', 'from "./acting-role"', 'from "./api-guard"', 'from "./presence"', 'from "./visitor-log"']) {
      assert.ok(!source.includes(legacy), `${file} must not reference a legacy workspace/identity path via ${legacy}`);
    }
  }
});

test("slice 6i: hierarchy/data partitions live in their features; lib hierarchy and data stay retired", () => {
  for (const gone of ["src/lib/hierarchy.ts", "src/lib/data.ts"]) {
    assert.ok(!exists(gone), `${gone} must stay deleted`);
  }
  for (const home of [
    "src/features/meetings/domain/invitation.ts",
    "src/features/meetings/domain/runtime.ts",
    "src/features/meetings/application/places.ts",
    "src/features/meetings/server/read-actions.ts",
    "src/features/meetings/infrastructure/read-models.ts",
    "src/features/workspace/domain/hierarchy.ts",
    "src/features/workspace/infrastructure/dress-code.ts",
    "src/features/workspace/infrastructure/visitors.ts",
    "src/features/workspace/server/loaders.ts",
    "src/features/delivery/infrastructure/verification-reads.ts",
    "src/features/projects/infrastructure/phase-reports.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its family`);
  }
  assert.ok(repoFile("src/features/meetings/domain/invitation.ts").includes("checkInvite"), "domain/invitation must carry invitation policy (extracted from lib/hierarchy)");
  assert.ok(repoFile("src/features/meetings/domain/runtime.ts").includes("localDiscussion"), "domain/runtime must carry the local transcript fallback (extracted from lib/hierarchy)");
  assert.ok(repoFile("src/features/workspace/domain/hierarchy.ts").includes("hierarchyTree"), "workspace/domain/hierarchy must carry org projections (extracted from lib/hierarchy)");
  assert.ok(repoFile("src/features/meetings/infrastructure/read-models.ts").includes("toScrumNote"), "infrastructure/read-models must carry the scrum-note mapper (extracted from lib/data)");
  assert.ok(repoFile("src/features/delivery/infrastructure/verification-reads.ts").includes("verificationForProject"), "delivery verification reads must carry the snapshot read model (extracted from lib/data)");
  assert.ok(repoFile("src/features/workspace/server/loaders.ts").includes("getContextPrompt"), "workspace/server/loaders must carry context composition (extracted from lib/data)");
  for (const specifier of ["@/lib/hierarchy", "@/lib/data"]) {
    assertNoLegacyImport(specifier, "rank vocabulary lives in @/shared/rank; meeting policy in @/features/meetings; data reads in their owning features");
  }
  for (const file of sourceTree()) {
    const source = repoFile(file);
    assert.ok(!source.includes('import("@/lib/hierarchy")'), `${file} must not dynamically import the retired hierarchy module`);
    assert.ok(!source.includes('import("@/lib/data")'), `${file} must not dynamically import the retired data module`);
    if (!file.startsWith("src/lib/")) continue;
    for (const legacy of ['from "./hierarchy"', 'from "./data"']) {
      assert.ok(!source.includes(legacy), `${file} must not reference a retired module via ${legacy}`);
    }
  }
});

test("slice 6j: chat/employee prompt families live in their features; lib assistant/chat/risk modules stay retired", () => {
  for (const gone of [
    "src/lib/assistant.ts",
    "src/lib/chat-context.ts",
    "src/lib/chat-decision-access.ts",
    "src/lib/chat-decision-actions.ts",
    "src/lib/chat-feedback.ts",
    "src/lib/chat-feedback-format.ts",
    "src/lib/chat-inline-actions.ts",
    "src/lib/chat-quick-responses.ts",
    "src/lib/employee-chat-assistant.ts",
    "src/lib/staff-chat-assistant.ts",
    "src/lib/enterprise-organization.ts",
    "src/lib/prompt-layers.ts",
    "src/lib/agent-swarm.ts",
    "src/lib/risk.ts",
  ]) {
    assert.ok(!exists(gone), `${gone} must stay deleted`);
  }
  for (const home of [
    "src/features/chat/application/staff-chat-prompt.ts",
    "src/features/chat/server/decision-context.ts",
    "src/features/chat/infrastructure/chat-decisions.ts",
    "src/features/chat/infrastructure/chat-feedback.ts",
    "src/features/chat/domain/feedback.ts",
    "src/features/chat/domain/inline-actions.ts",
    "src/features/chat/domain/quick-responses.ts",
    "src/features/chat/domain/session.ts",
    "src/features/employee/application/chat-prompt.ts",
    "src/features/employee/infrastructure/agent-swarm.ts",
    "src/features/meetings/application/scrum.ts",
    "src/features/delivery/domain/projection.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its family`);
  }
  assert.ok(repoFile("src/features/chat/application/staff-chat-prompt.ts").includes("buildStaffChatSystemPrompt"), "staff-chat-prompt must carry the staff prompt builders (merged from lib/staff-chat-assistant + lib/assistant)");
  assert.ok(!repoFile("src/features/chat/application/staff-chat-prompt.ts").includes("function localAnswer"), "the orphaned lib/assistant localAnswer cluster must stay retired");
  assert.ok(repoFile("src/features/delivery/domain/projection.ts").includes("projectRisk"), "delivery projection must carry the risk projection (extracted from lib/risk)");
  for (const specifier of [
    "@/lib/assistant",
    "@/lib/chat-context",
    "@/lib/chat-decision-access",
    "@/lib/chat-decision-actions",
    "@/lib/chat-feedback",
    "@/lib/chat-feedback-format",
    "@/lib/chat-inline-actions",
    "@/lib/chat-quick-responses",
    "@/lib/employee-chat-assistant",
    "@/lib/staff-chat-assistant",
    "@/lib/enterprise-organization",
    "@/lib/prompt-layers",
    "@/lib/agent-swarm",
    "@/lib/risk",
  ]) {
    assertNoLegacyImport(specifier, "canonical homes are under @/features/chat, @/features/employee, @/features/meetings, or @/features/delivery (or their barrels)");
  }
  for (const file of sourceTree()) {
    const source = repoFile(file);
    for (const legacy of ['import("@/lib/assistant', 'import("@/lib/chat-', 'import("@/lib/staff-chat', 'import("@/lib/employee-chat', 'import("@/lib/enterprise-org', 'import("@/lib/prompt-layers', 'import("@/lib/agent-swarm', 'import("@/lib/risk"']) {
      assert.ok(!source.includes(legacy), `${file} must not dynamically import a legacy chat path`);
    }
    if (!file.startsWith("src/lib/")) continue;
    for (const legacy of ['from "./assistant"', 'from "./chat-context"', 'from "./chat-decision-access"', 'from "./chat-decision-actions"', 'from "./chat-feedback"', 'from "./chat-inline-actions"', 'from "./chat-quick-responses"', 'from "./employee-chat-assistant"', 'from "./staff-chat-assistant"', 'from "./enterprise-organization"', 'from "./prompt-layers"', 'from "./agent-swarm"', 'from "./risk"']) {
      assert.ok(!source.includes(legacy), `${file} must not reference a legacy chat path via ${legacy}`);
    }
  }
});

test("slice 6k: management boards live in projects/domain; lib management modules stay retired", () => {
  for (const gone of ["src/lib/management.ts", "src/lib/management-style.ts"]) {
    assert.ok(!exists(gone), `${gone} must stay deleted`);
  }
  for (const home of [
    "src/features/projects/domain/management.ts",
    "src/features/projects/domain/management-style.ts",
    "src/features/projects/domain/gantt.ts",
    "src/features/projects/domain/scrum-board.ts",
    "src/features/projects/domain/kanban.ts",
    "src/shared/sdlc.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its family`);
  }
  assert.ok(repoFile("src/features/projects/domain/gantt.ts").includes("buildGantt"), "domain/gantt must carry the Gantt builder (split from lib/management)");
  assert.ok(repoFile("src/features/projects/domain/management-style.ts").includes("MANAGEMENT_STYLE_META"), "domain/management-style must carry style metadata (extracted from lib/management-style)");
  assert.ok(repoFile("src/shared/sdlc.ts").includes("SDLC_PHASES"), "shared/sdlc must carry the phase catalogue (extracted from lib/sdlc)");
  for (const specifier of ["@/lib/management", "@/lib/management-style"]) {
    assertNoLegacyImport(specifier, "canonical homes are @/shared/management-style, @/shared/sdlc, and the @/features/projects barrel");
  }
  for (const file of sourceTree()) {
    const source = repoFile(file);
    assert.ok(!source.includes('import("@/lib/management'), `${file} must not dynamically import a retired management path`);
    if (!file.startsWith("src/lib/")) continue;
    for (const legacy of ['from "./management"', 'from "./management-style"']) {
      assert.ok(!source.includes(legacy), `${file} must not reference a retired management path via ${legacy}`);
    }
  }
});

test("slice 6l: forwarders and small leaves retired; lib auth/db/hitl/verification modules stay deleted", () => {
  for (const gone of [
    "src/lib/auth/bootstrap-rules.ts",
    "src/lib/auth/bootstrap.ts",
    "src/lib/auth/ceo.ts",
    "src/lib/auth/guest-grant.ts",
    "src/lib/auth/operator-wording.ts",
    "src/lib/auth/password.ts",
    "src/lib/auth/session-rules.ts",
    "src/lib/auth/session.ts",
    "src/lib/request-options.ts",
    "src/lib/provider-request.ts",
    "src/lib/db/process-lock.ts",
    "src/lib/db/retry-sqlite.ts",
    "src/lib/hitl/pending.ts",
    "src/lib/hitl/types.ts",
    "src/lib/poc-approval-review.ts",
    "src/lib/verification/ingest.ts",
    "src/lib/verification/rasq-client.ts",
    "src/lib/verification/source.ts",
  ]) {
    assert.ok(!exists(gone), `${gone} must stay deleted`);
  }
  for (const home of [
    "src/platform/db/process-lock.ts",
    "src/platform/db/retry-sqlite.ts",
    "src/features/approvals/domain/hitl.ts",
    "src/features/approvals/infrastructure/pending.ts",
    "src/features/approvals/domain/poc-approval-review.ts",
    "src/features/meetings/server/pending-actions.ts",
    "src/features/retrieval/infrastructure/ingest.ts",
    "src/features/retrieval/infrastructure/rasq-client.ts",
    "src/features/retrieval/infrastructure/source.ts",
    "src/features/retrieval/server/verification-actions.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its family`);
  }
  for (const specifier of [
    "@/lib/auth/bootstrap",
    "@/lib/auth/session",
    "@/lib/request-options",
    "@/lib/provider-request",
    "@/lib/db/process-lock",
    "@/lib/db/retry-sqlite",
    "@/lib/hitl/pending",
    "@/lib/hitl/types",
    "@/lib/poc-approval-review",
    "@/lib/verification/ingest",
    "@/lib/verification/rasq-client",
    "@/lib/verification/source",
  ]) {
    assertNoLegacyImport(specifier, "canonical homes are platform/auth, platform/ai, platform/db, approvals, or retrieval (or their barrels/seams)");
  }
});

test("slice 6m: delegation family retired; lib project-delegation modules stay deleted", () => {
  for (const gone of [
    "src/lib/project-delegation.ts",
    "src/lib/project-delegation-lifecycle.ts",
    "src/lib/project-delegation-runtime.ts",
    "src/lib/project-delegation-runtime-store.ts",
    "src/lib/delegation-cockpit.ts",
  ]) {
    assert.ok(!exists(gone), `${gone} must stay deleted`);
  }
  for (const home of [
    "src/features/delegation/domain/lifecycle.ts",
    "src/features/delegation/infrastructure/project-delegation.ts",
    "src/features/delegation/infrastructure/delegation-cockpit.ts",
    "src/features/delegation/infrastructure/runtime/project-delegation-runtime.ts",
    "src/features/delegation/infrastructure/runtime/project-delegation-runtime-store.ts",
    "src/features/delegation/server/engine-actions.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its family`);
  }
  for (const specifier of [
    "@/lib/project-delegation",
    "@/lib/project-delegation-lifecycle",
    "@/lib/project-delegation-runtime",
    "@/lib/project-delegation-runtime-store",
    "@/lib/delegation-cockpit",
  ]) {
    assertNoLegacyImport(specifier, "canonical homes are features/delegation (domain/infrastructure/server seam) or features/workflows");
  }
});

test("slice 6n: audit family retired; lib audit modules stay deleted", () => {
  for (const gone of [
    "src/lib/audit.ts",
    "src/lib/audit-retention.ts",
  ]) {
    assert.ok(!exists(gone), `${gone} must stay deleted`);
  }
  for (const home of [
    "src/features/audit/infrastructure/audit.ts",
    "src/features/audit/infrastructure/retention-store.ts",
    "src/features/audit/server/retention-actions.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its family`);
  }
  for (const specifier of [
    "@/lib/audit",
    "@/lib/audit-retention",
  ]) {
    assertNoLegacyImport(specifier, "canonical homes are features/audit infrastructure or its server seam");
  }
});

test("slice 6o: tooling mechanical batch retired; lib/tooling leaves stay deleted", () => {
  for (const gone of [
    "src/lib/tooling/sidecar/client.ts",
    "src/lib/tooling/sidecar/contracts.ts",
    "src/lib/tooling/sidecar/flags.ts",
    "src/lib/tooling/sidecar/telemetry.ts",
    "src/lib/tooling/sidecar/trace-span.ts",
    "src/lib/tooling/http-egress.ts",
    "src/lib/tooling/net-guard.ts",
    "src/lib/tooling/workspace-root.ts",
    "src/lib/tooling/telegram-config.ts",
    "src/lib/tooling/telegram-delivery.ts",
    "src/lib/tooling/csrf.ts",
    "src/lib/tooling/token.ts",
    "src/lib/tooling/errors.ts",
    "src/lib/tooling/direct-contract.ts",
    "src/lib/tooling/tool-call-inspection.ts",
    "src/lib/tooling/cli-format.ts",
    "src/lib/tooling/mcp-auth.ts",
    "src/lib/tooling/mcp-client.ts",
    "src/lib/tooling/mcp-http.ts",
    "src/lib/tooling/mcp-oauth.ts",
    "src/lib/tooling/mcp-rate-limit.ts",
    "src/lib/tooling/mcp-server.ts",
    "src/lib/tooling/mcp-stdio.ts",
    "src/lib/tooling/mcp-token.ts",
    "src/lib/tooling/mcp-approval-notifications.ts",
  ]) {
    assert.ok(!exists(gone), `${gone} must stay deleted`);
  }
  for (const home of [
    "src/features/tooling/infrastructure/transport/sidecar/client.ts",
    "src/features/tooling/infrastructure/transport/sidecar/contracts.ts",
    "src/features/tooling/infrastructure/transport/sidecar/flags.ts",
    "src/features/tooling/infrastructure/transport/sidecar/telemetry.ts",
    "src/features/tooling/infrastructure/transport/sidecar/trace-span.ts",
    "src/features/tooling/infrastructure/transport/http-egress.ts",
    "src/features/tooling/infrastructure/transport/net-guard.ts",
    "src/features/tooling/infrastructure/workspace-root.ts",
    "src/features/approvals/infrastructure/telegram-config.ts",
    "src/features/approvals/infrastructure/telegram-delivery.ts",
    "src/platform/http/csrf.ts",
    "src/features/approvals/infrastructure/token.ts",
    "src/features/tooling/domain/errors.ts",
    "src/features/tooling/domain/direct-contract.ts",
    "src/features/tooling/infrastructure/inspection.ts",
    "scripts/operator/tooling/cli-format.ts",
    "src/features/tooling/infrastructure/mcp-auth.ts",
    "src/features/tooling/infrastructure/mcp-client.ts",
    "src/features/tooling/infrastructure/mcp-http.ts",
    "src/features/tooling/infrastructure/mcp-oauth.ts",
    "src/features/tooling/infrastructure/mcp-rate-limit.ts",
    "src/features/tooling/infrastructure/mcp-server.ts",
    "src/features/tooling/infrastructure/mcp-stdio.ts",
    "src/features/tooling/infrastructure/mcp-token.ts",
    "src/features/tooling/infrastructure/mcp-approval-notifications.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its family`);
  }
  for (const specifier of [
    "@/lib/tooling/sidecar/client",
    "@/lib/tooling/sidecar/contracts",
    "@/lib/tooling/sidecar/flags",
    "@/lib/tooling/sidecar/telemetry",
    "@/lib/tooling/sidecar/trace-span",
    "@/lib/tooling/http-egress",
    "@/lib/tooling/net-guard",
    "@/lib/tooling/workspace-root",
    "@/lib/tooling/telegram-config",
    "@/lib/tooling/telegram-delivery",
    "@/lib/tooling/csrf",
    "@/lib/tooling/token",
    "@/lib/tooling/errors",
    "@/lib/tooling/direct-contract",
    "@/lib/tooling/tool-call-inspection",
    "@/lib/tooling/cli-format",
    "@/lib/tooling/mcp-auth",
    "@/lib/tooling/mcp-client",
    "@/lib/tooling/mcp-http",
    "@/lib/tooling/mcp-oauth",
    "@/lib/tooling/mcp-rate-limit",
    "@/lib/tooling/mcp-server",
    "@/lib/tooling/mcp-stdio",
    "@/lib/tooling/mcp-token",
    "@/lib/tooling/mcp-approval-notifications",
  ]) {
    assertNoLegacyImport(specifier, "canonical homes are features/tooling (domain/infrastructure/transport/barrel), features/approvals, platform/http, or scripts/operator/tooling");
  }
});

test("slice 6p: tooling application core retired; lib/tooling engine modules stay deleted", () => {
  for (const gone of [
    "src/lib/tooling/orchestrator.ts",
    "src/lib/tooling/persistence.ts",
    "src/lib/tooling/policy.ts",
    "src/lib/tooling/registry.ts",
    "src/lib/tooling/direct-run.ts",
    "src/lib/tooling/loop-contract.ts",
    "src/lib/tooling/chat-loop.ts",
    "src/lib/tooling/chat-tool-gates.ts",
    "src/lib/tooling/chat-tool-suggestions.ts",
  ]) {
    assert.ok(!exists(gone), `${gone} must stay deleted`);
  }
  for (const home of [
    "src/features/tooling/infrastructure/orchestrator.ts",
    "src/features/tooling/infrastructure/direct-run.ts",
    "src/features/tooling/infrastructure/persistence/tool-requests.ts",
    "src/features/tooling/server/persistence-actions.ts",
    "src/features/tooling/server/orchestrator-actions.ts",
    "src/features/chat/infrastructure/chat-loop.ts",
    "src/features/chat/infrastructure/chat-tool-gates.ts",
    "src/features/chat/domain/chat-tool-suggestions.ts",
    "src/features/chat/domain/loop-contract.ts",
    "src/features/tooling/domain/loop-contract.ts",
    "src/features/chat/server/tool-gate-actions.ts",
    "src/features/tooling/server/mcp-actions.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its family`);
  }
  for (const specifier of [
    "@/lib/tooling/orchestrator",
    "@/lib/tooling/persistence",
    "@/lib/tooling/policy",
    "@/lib/tooling/registry",
    "@/lib/tooling/direct-run",
    "@/lib/tooling/loop-contract",
    "@/lib/tooling/chat-loop",
    "@/lib/tooling/chat-tool-gates",
    "@/lib/tooling/chat-tool-suggestions",
  ]) {
    assertNoLegacyImport(specifier, "canonical homes are features/tooling (domain/infrastructure/server seams, ai/tools registry+policy), features/chat (domain/infrastructure/server seam), or the owning feature barrels");
  }
});

test("slice 6q: deepagent split retired; lib/tooling/deepagent modules stay deleted", () => {
  for (const gone of [
    "src/lib/tooling/deepagent/checkpoint-saver.ts",
    "src/lib/tooling/deepagent/context-budget.ts",
    "src/lib/tooling/deepagent/continuations.ts",
    "src/lib/tooling/deepagent/graph.ts",
    "src/lib/tooling/deepagent/meeting-graph.ts",
    "src/lib/tooling/deepagent/meeting-subagents.ts",
    "src/lib/tooling/deepagent/offload.ts",
    "src/lib/tooling/deepagent/provider-model.ts",
    "src/lib/tooling/deepagent/provider-transcript.ts",
    "src/lib/tooling/deepagent/report-graph.ts",
    "src/lib/tooling/deepagent/report-guard.ts",
    "src/lib/tooling/deepagent/run-bindings.ts",
    "src/lib/tooling/deepagent/semaphore.ts",
    "src/lib/tooling/deepagent/todos.ts",
    "src/lib/tooling/deepagent/workflow-trace.ts",
  ]) {
    assert.ok(!exists(gone), `${gone} must stay deleted`);
  }
  for (const home of [
    "src/features/delegation/infrastructure/deepagent/checkpoint-saver.ts",
    "src/features/delegation/infrastructure/deepagent/continuations.ts",
    "src/features/delegation/infrastructure/deepagent/graph.ts",
    "src/features/delegation/infrastructure/deepagent/offload.ts",
    "src/features/delegation/infrastructure/deepagent/run-bindings.ts",
    "src/features/delegation/infrastructure/deepagent/todos.ts",
    "src/features/meetings/infrastructure/deepagent/meeting-graph.ts",
    "src/features/meetings/infrastructure/deepagent/meeting-subagents.ts",
    "src/features/meetings/infrastructure/deepagent/workflow-trace.ts",
    "src/features/delivery/infrastructure/deepagent/report-graph.ts",
    "src/features/delivery/infrastructure/deepagent/semaphore.ts",
    "src/platform/ai/provider-model.ts",
    "src/platform/ai/provider-transcript.ts",
    "src/platform/ai/report-guard.ts",
    "src/features/delegation/server/deepagent-actions.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its family`);
  }
  for (const specifier of [
    "@/lib/tooling/deepagent/checkpoint-saver",
    "@/lib/tooling/deepagent/context-budget",
    "@/lib/tooling/deepagent/continuations",
    "@/lib/tooling/deepagent/graph",
    "@/lib/tooling/deepagent/meeting-graph",
    "@/lib/tooling/deepagent/meeting-subagents",
    "@/lib/tooling/deepagent/offload",
    "@/lib/tooling/deepagent/provider-model",
    "@/lib/tooling/deepagent/provider-transcript",
    "@/lib/tooling/deepagent/report-graph",
    "@/lib/tooling/deepagent/report-guard",
    "@/lib/tooling/deepagent/run-bindings",
    "@/lib/tooling/deepagent/semaphore",
    "@/lib/tooling/deepagent/todos",
    "@/lib/tooling/deepagent/workflow-trace",
  ]) {
    assertNoLegacyImport(specifier, "canonical homes are features/delegation deepagent infrastructure (+server seam), features/meetings or delivery deepagent infrastructure, or platform/ai provider adaptation");
  }
});

test("slice 6r: delivery harness subdomains retired; lib delivery-harness modules stay deleted", () => {
  for (const gone of [
    "src/lib/sdlc-harness/artifact-storage.ts",
    "src/lib/sdlc-harness/composite-backend.ts",
    "src/lib/sdlc-harness/model-context.ts",
    "src/lib/sdlc-harness/publish-artifact.ts",
    "src/lib/sdlc-harness/versioned.ts",
    "src/lib/sdlc-harness/virtual-path.ts",
    "src/lib/sdlc-harness/sandbox-client.ts",
    "src/lib/sdlc-harness/sandbox-exec-client.ts",
    "src/lib/sdlc-harness/sandbox-exec-paths.ts",
    "src/lib/sdlc-harness/sandbox-exec-transport.ts",
    "src/lib/sdlc-harness/sandbox-transport.ts",
    "src/lib/sdlc-harness/skill-backfill.ts",
    "src/lib/sdlc-harness/skill-frontmatter.ts",
    "src/lib/sdlc-harness/skill-pointers.ts",
    "src/lib/sdlc-harness/skill-sync.ts",
    "src/lib/sdlc-harness/async/audit.ts",
    "src/lib/sdlc-harness/async/flags.ts",
    "src/lib/sdlc-harness/async/runner.ts",
    "src/lib/sdlc-harness/async/tasks.ts",
    "src/lib/sdlc-harness/cost/audit.ts",
    "src/lib/sdlc-harness/cost/budget.ts",
    "src/lib/sdlc-harness/cost/flags.ts",
    "src/lib/sdlc-harness/cost/ledger.ts",
    "src/lib/sdlc-harness/cost/pricing.ts",
    "src/lib/sdlc-harness/cost/promote.ts",
    "src/lib/sdlc-harness/cr-graph/audit.ts",
    "src/lib/sdlc-harness/cr-graph/contracts.ts",
    "src/lib/sdlc-harness/cr-graph/controller.ts",
    "src/lib/sdlc-harness/cr-graph/flags.ts",
    "src/lib/sdlc-harness/cr-graph/ledger.ts",
    "src/lib/sdlc-harness/cr-graph/plan.ts",
    "src/lib/sdlc-harness/cr-graph/triage.ts",
    "src/lib/sdlc-harness/cr-graph/verify.ts",
    "src/lib/sdlc-harness/gates/criteria.ts",
    "src/lib/sdlc-harness/gates/dossier.ts",
    "src/lib/sdlc-harness/gates/evaluate.ts",
    "src/lib/sdlc-harness/gates/evidence.ts",
    "src/lib/sdlc-harness/gates/flags.ts",
    "src/lib/sdlc-harness/gates/guard.ts",
    "src/lib/sdlc-harness/gates/ledger.ts",
    "src/lib/sdlc-harness/gates/review.ts",
  ]) {
    assert.ok(!exists(gone), `${gone} must stay deleted`);
  }
  for (const home of [
    "src/features/delivery/infrastructure/artifact-storage.ts",
    "src/features/delivery/infrastructure/composite-backend.ts",
    "src/features/delivery/infrastructure/model-context.ts",
    "src/features/delivery/infrastructure/publish-artifact.ts",
    "src/features/delivery/infrastructure/versioned.ts",
    "src/features/delivery/infrastructure/virtual-path.ts",
    "src/features/delivery/infrastructure/sandbox/sandbox-client.ts",
    "src/features/delivery/infrastructure/sandbox/sandbox-exec-client.ts",
    "src/features/delivery/infrastructure/sandbox/sandbox-exec-paths.ts",
    "src/features/delivery/infrastructure/sandbox/sandbox-exec-transport.ts",
    "src/features/delivery/infrastructure/sandbox/sandbox-transport.ts",
    "src/features/delivery/infrastructure/skills/backfill.ts",
    "src/features/delivery/infrastructure/skills/frontmatter.ts",
    "src/features/delivery/infrastructure/skills/pointers.ts",
    "src/features/delivery/infrastructure/skills/sync.ts",
    "src/features/delivery/infrastructure/async/audit.ts",
    "src/features/delivery/infrastructure/async/flags.ts",
    "src/features/delivery/infrastructure/async/runner.ts",
    "src/features/delivery/infrastructure/async/tasks.ts",
    "src/features/delivery/infrastructure/cost/audit.ts",
    "src/features/delivery/infrastructure/cost/budget.ts",
    "src/features/delivery/infrastructure/cost/flags.ts",
    "src/features/delivery/infrastructure/cost/ledger.ts",
    "src/features/delivery/infrastructure/cost/pricing.ts",
    "src/features/delivery/infrastructure/cost/promote.ts",
    "src/features/delivery/infrastructure/cr-graph/audit.ts",
    "src/features/delivery/infrastructure/cr-graph/contracts.ts",
    "src/features/delivery/infrastructure/cr-graph/controller.ts",
    "src/features/delivery/infrastructure/cr-graph/flags.ts",
    "src/features/delivery/infrastructure/cr-graph/ledger.ts",
    "src/features/delivery/infrastructure/cr-graph/plan.ts",
    "src/features/delivery/infrastructure/cr-graph/triage.ts",
    "src/features/delivery/infrastructure/cr-graph/verify.ts",
    "src/features/delivery/domain/gates/criteria.ts",
    "src/features/delivery/infrastructure/gates/dossier.ts",
    "src/features/delivery/infrastructure/gates/evaluate.ts",
    "src/features/delivery/infrastructure/gates/evidence.ts",
    "src/features/delivery/infrastructure/gates/flags.ts",
    "src/features/delivery/infrastructure/gates/guard.ts",
    "src/features/delivery/infrastructure/gates/ledger.ts",
    "src/features/delivery/infrastructure/gates/review.ts",
    "src/features/delivery/server/gate-actions.ts",
    "src/features/delivery/server/harness-actions.ts",
    "src/features/knowledge/server/skill-storage-actions.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its family`);
  }
  for (const specifier of [
    "@/lib/sdlc-harness/artifact-storage",
    "@/lib/sdlc-harness/composite-backend",
    "@/lib/sdlc-harness/model-context",
    "@/lib/sdlc-harness/publish-artifact",
    "@/lib/sdlc-harness/versioned",
    "@/lib/sdlc-harness/virtual-path",
    "@/lib/sdlc-harness/sandbox-client",
    "@/lib/sdlc-harness/sandbox-exec-client",
    "@/lib/sdlc-harness/sandbox-exec-paths",
    "@/lib/sdlc-harness/sandbox-exec-transport",
    "@/lib/sdlc-harness/sandbox-transport",
    "@/lib/sdlc-harness/skill-backfill",
    "@/lib/sdlc-harness/skill-frontmatter",
    "@/lib/sdlc-harness/skill-pointers",
    "@/lib/sdlc-harness/skill-sync",
    "@/lib/sdlc-harness/async/audit",
    "@/lib/sdlc-harness/async/flags",
    "@/lib/sdlc-harness/async/runner",
    "@/lib/sdlc-harness/async/tasks",
    "@/lib/sdlc-harness/cost/audit",
    "@/lib/sdlc-harness/cost/budget",
    "@/lib/sdlc-harness/cost/flags",
    "@/lib/sdlc-harness/cost/ledger",
    "@/lib/sdlc-harness/cost/pricing",
    "@/lib/sdlc-harness/cost/promote",
    "@/lib/sdlc-harness/cr-graph/audit",
    "@/lib/sdlc-harness/cr-graph/contracts",
    "@/lib/sdlc-harness/cr-graph/controller",
    "@/lib/sdlc-harness/cr-graph/flags",
    "@/lib/sdlc-harness/cr-graph/ledger",
    "@/lib/sdlc-harness/cr-graph/plan",
    "@/lib/sdlc-harness/cr-graph/triage",
    "@/lib/sdlc-harness/cr-graph/verify",
    "@/lib/sdlc-harness/gates/criteria",
    "@/lib/sdlc-harness/gates/dossier",
    "@/lib/sdlc-harness/gates/evaluate",
    "@/lib/sdlc-harness/gates/evidence",
    "@/lib/sdlc-harness/gates/flags",
    "@/lib/sdlc-harness/gates/guard",
    "@/lib/sdlc-harness/gates/ledger",
    "@/lib/sdlc-harness/gates/review",
  ]) {
    assertNoLegacyImport(specifier, "canonical homes are features/delivery infrastructure/domain + server seams, or the owning feature barrels");
  }
});

test("slice 6s: delegation harness retired; lib delegation modules stay deleted", () => {
  for (const gone of [
    "src/lib/sdlc-harness/delegation/audit.ts",
    "src/lib/sdlc-harness/delegation/context.ts",
    "src/lib/sdlc-harness/delegation/contracts.ts",
    "src/lib/sdlc-harness/delegation/deepagent-reports.ts",
    "src/lib/sdlc-harness/delegation/dispatch.ts",
    "src/lib/sdlc-harness/delegation/dispatch-executor.ts",
    "src/lib/sdlc-harness/delegation/durable-reports.ts",
    "src/lib/sdlc-harness/delegation/flags.ts",
    "src/lib/sdlc-harness/delegation/identity.ts",
    "src/lib/sdlc-harness/delegation/meeting-transcript.ts",
    "src/lib/sdlc-harness/delegation/project-scope.ts",
    "src/lib/sdlc-harness/delegation/report-specialist-score.ts",
    "src/lib/sdlc-harness/delegation/reports.ts",
    "src/lib/sdlc-harness/delegation/reports-reviewers.ts",
  ]) {
    assert.ok(!exists(gone), `${gone} must stay deleted`);
  }
  for (const home of [
    "src/features/delegation/infrastructure/audit.ts",
    "src/features/delegation/infrastructure/context.ts",
    "src/features/delegation/infrastructure/contracts.ts",
    "src/features/delegation/infrastructure/deepagent-reports.ts",
    "src/features/delegation/infrastructure/dispatch.ts",
    "src/features/delegation/infrastructure/dispatch-executor.ts",
    "src/features/delegation/infrastructure/durable-reports.ts",
    "src/platform/config/delegation-flags.ts",
    "src/features/delegation/infrastructure/identity.ts",
    "src/features/delegation/infrastructure/meeting-transcript.ts",
    "src/features/delegation/infrastructure/project-scope.ts",
    "src/features/delegation/infrastructure/reports.ts",
    "src/features/delegation/infrastructure/reports-reviewers.ts",
    "src/features/delegation/domain/report-specialist-score.ts",
    "src/features/delegation/server/dispatch-actions.ts",
    "src/features/delegation/server/contract-actions.ts",
    "src/features/delegation/server/report-actions.ts",
    "src/features/delivery/server/report-actions.ts",
    "src/features/delivery/server/version-actions.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its family`);
  }
  for (const specifier of [
    "@/lib/sdlc-harness/delegation/audit",
    "@/lib/sdlc-harness/delegation/context",
    "@/lib/sdlc-harness/delegation/contracts",
    "@/lib/sdlc-harness/delegation/deepagent-reports",
    "@/lib/sdlc-harness/delegation/dispatch",
    "@/lib/sdlc-harness/delegation/dispatch-executor",
    "@/lib/sdlc-harness/delegation/durable-reports",
    "@/lib/sdlc-harness/delegation/flags",
    "@/lib/sdlc-harness/delegation/identity",
    "@/lib/sdlc-harness/delegation/meeting-transcript",
    "@/lib/sdlc-harness/delegation/project-scope",
    "@/lib/sdlc-harness/delegation/report-specialist-score",
    "@/lib/sdlc-harness/delegation/reports",
    "@/lib/sdlc-harness/delegation/reports-reviewers",
  ]) {
    assertNoLegacyImport(specifier, "canonical homes are features/delegation infrastructure/domain + server seams");
  }
});

test("slice 6t: sdlc core and service bindings retired; src/lib deleted", () => {
  for (const gone of [
    "src/lib/sdlc.ts",
    "src/lib/sdlc-reports.ts",
    "src/lib/tooling/service-bindings.ts",
    "src/lib",
  ]) {
    assert.ok(!exists(gone), `${gone} must stay deleted`);
  }
  for (const home of [
    "src/shared/sdlc.ts",
    "src/features/delivery/domain/phase-artifact.ts",
    "src/features/delivery/infrastructure/sdlc-reports.ts",
    "src/features/delivery/server/phase-report-actions.ts",
    "src/features/workspace/server/context-actions.ts",
    "src/features/tooling/infrastructure/service-bindings.ts",
    "src/features/projects/server/tool-actions.ts",
    "src/features/knowledge/server/tool-actions.ts",
    "src/features/agents/server/tool-actions.ts",
    "src/features/workspace/server/tool-actions.ts",
    "src/features/finance/server/tool-actions.ts",
    "src/features/meetings/server/tool-actions.ts",
    "src/features/notifications/server/tool-actions.ts",
    "src/features/delegation/server/tool-actions.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its family`);
  }
  for (const specifier of [
    "@/lib/sdlc",
    "@/lib/sdlc-reports",
    "@/lib/tooling/service-bindings",
  ]) {
    assertNoLegacyImport(specifier, "canonical homes are @/shared/sdlc, delivery infrastructure/domain + seams, and tooling infrastructure with per-feature tool seams");
  }
});

test("slice 6u: @/db forwarders retired; src/db deleted", () => {
  for (const gone of [
    "src/db/index.ts",
    "src/db/schema.ts",
    "src/db/seed.ts",
    "src/db",
  ]) {
    assert.ok(!exists(gone), `${gone} must stay deleted`);
  }
  for (const specifier of [
    "@/db",
    "@/db/schema",
    "@/db/seed",
  ]) {
    assertNoLegacyImport(specifier, "canonical homes are @/platform/db/client, @/platform/db/schema/index, @/platform/db/seed/core (generic primitives) plus feature seed seams, and @/platform/db/repositories/ai-call-spans");
  }
});

test("slice 6v: in-budget size ceilings deleted; entries stay deleted", () => {
  const sizes = repoFile("scripts/architecture/legacy-sizes.mjs");
  for (const retired of [
    "src/features/agents/ui/AgentsConsole.tsx",
    "src/features/agents/ui/OfficeLayoutEditor.tsx",
    "src/features/audit/ui/AiCallsConsole.tsx",
    "src/features/chat/ui/ChatToolGatesConsole.tsx",
    "src/features/knowledge/ui/ContextsConsole.tsx",
    "src/features/projects/ui/CreateProjectForm.tsx",
    "src/features/projects/ui/DashboardView.tsx",
    "src/features/delegation/ui/DelegationCockpit.tsx",
    "src/features/delivery/ui/PhaseGatePanel.tsx",
    "src/features/projects/ui/ProjectDetailView.tsx",
    "src/features/projects/ui/ProjectLifecyclePanel.tsx",
    "src/features/employee/ui/EmployeeWorkstationView.tsx",
    "src/features/employee/ui/ModWorkspaceConsole.tsx",
    "src/features/employee/ui/SmartVirtualOfficeScene.tsx",
    "src/features/finance/ui/FinanceConsole.tsx",
    "src/features/workspace/ui/guide/GuideView.tsx",
    "src/features/approvals/ui/HitlCenter.tsx",
    "src/features/projects/ui/management/ManagementDashboard.tsx",
    "src/features/meetings/ui/MeetingComposer.tsx",
    "src/features/approvals/infrastructure/ingress/session.ts",
    "src/features/workspace/ui/office/OfficeView.tsx",
    "src/features/tooling/ui/ToolsLauncher.tsx",
    "src/features/workspace/ui/office/bot-glb.ts",
    "src/features/workspace/ui/organization/OrganizationView.tsx",
    "src/features/knowledge/ui/SkillsConsole.tsx",
    "src/features/visual-guide/ui/MermaidDiagram.tsx",
    "src/features/visual-guide/ui/VisualGuideView.tsx",
    "src/features/visual-guide/ui/diagrams.ts",
    "src/features/workflows/ui/WorkflowView.tsx",
  ]) {
    assert.ok(!sizes.includes(`"${retired}":`), `${retired} ceiling must stay deleted (file is in budget)`);
  }
});

test("slice 6w: evaluate/checkpoint-saver extractions in budget; ceilings stay deleted", () => {
  const sizes = repoFile("scripts/architecture/legacy-sizes.mjs");
  for (const retired of [
    "src/features/delivery/infrastructure/gates/evaluate.ts",
    "src/features/delegation/infrastructure/deepagent/checkpoint-saver.ts",
  ]) {
    assert.ok(!sizes.includes(`"${retired}":`), `${retired} ceiling must stay deleted (file is in budget)`);
  }
  for (const home of [
    "src/features/delivery/infrastructure/gates/canonical-evidence.ts",
    "src/features/delegation/infrastructure/deepagent/checkpoint-encoding.ts",
    "src/features/delegation/infrastructure/deepagent/owner-bound-checkpoint-saver.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its extraction`);
  }
});

test("slice 6x: meetings/continuations extractions in budget; ceilings stay deleted", () => {
  const sizes = repoFile("scripts/architecture/legacy-sizes.mjs");
  for (const retired of [
    "src/features/meetings/infrastructure/meetings.ts",
    "src/features/delegation/infrastructure/deepagent/continuations.ts",
  ]) {
    assert.ok(!sizes.includes(`"${retired}":`), `${retired} ceiling must stay deleted (file is in budget)`);
  }
  for (const home of [
    "src/features/meetings/infrastructure/meeting-facts.ts",
    "src/features/delegation/infrastructure/deepagent/continuation-queue.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its extraction`);
  }
});

test("slice 6y: chat-loop/ledger extractions in budget; ceilings stay deleted", () => {
  const sizes = repoFile("scripts/architecture/legacy-sizes.mjs");
  for (const retired of [
    "src/features/chat/infrastructure/chat-loop.ts",
    "src/features/delivery/infrastructure/gates/ledger.ts",
  ]) {
    assert.ok(!sizes.includes(`"${retired}":`), `${retired} ceiling must stay deleted (file is in budget)`);
  }
  for (const home of [
    "src/features/chat/infrastructure/chat-loop-call.ts",
    "src/features/delivery/infrastructure/gates/gate-validation.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its extraction`);
  }
});

test("slice 6z: AppShell/routing extractions in budget; ceilings stay deleted", () => {
  const sizes = repoFile("scripts/architecture/legacy-sizes.mjs");
  for (const retired of [
    "src/components/layout/AppShell.tsx",
    "src/features/workspace/ui/office/routing.ts",
  ]) {
    assert.ok(!sizes.includes(`"${retired}":`), `${retired} ceiling must stay deleted (file is in budget)`);
  }
  for (const home of [
    "src/components/layout/nav-sections.ts",
    "src/features/workspace/ui/office/obstacles.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its extraction`);
  }
});

test("slice 6aa: route handlers in function budget; route ceilings stay deleted", () => {
  const sizes = repoFile("scripts/architecture/legacy-sizes.mjs");
  for (const retired of [
    "src/app/api/employee/smart-workstation/swarm/route.ts",
    "src/app/api/notify/email/route.ts",
    "src/app/api/notify/telegram/route.ts",
    "src/app/api/scrum/route.ts",
    "src/app/api/tool-approvals/[requestId]/route.ts",
  ]) {
    assert.ok(!sizes.includes(`"${retired}":`), `${retired} route ceiling must stay deleted (handlers in budget)`);
  }
});

test("slice 6ab: report-graph/ai-calls extractions in budget; ceilings stay deleted", () => {
  const sizes = repoFile("scripts/architecture/legacy-sizes.mjs");
  for (const retired of [
    "src/features/delivery/infrastructure/deepagent/report-graph.ts",
    "src/features/telemetry/infrastructure/ai-calls.ts",
  ]) {
    assert.ok(!sizes.includes(`"${retired}":`), `${retired} ceiling must stay deleted (file is in budget)`);
  }
  for (const home of [
    "src/features/delivery/infrastructure/deepagent/report-graph-messages.ts",
    "src/features/delivery/infrastructure/deepagent/report-graph-prompts.ts",
    "src/features/telemetry/infrastructure/ai-call-reads.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its extraction`);
  }
});

test("slice 6ac: cli-format/controller extractions in budget; ceilings stay deleted", () => {
  const sizes = repoFile("scripts/architecture/legacy-sizes.mjs");
  for (const retired of [
    "src/features/delivery/infrastructure/cr-graph/controller.ts",
    "scripts/operator/tooling/cli-format.ts",
  ]) {
    assert.ok(!sizes.includes(`"${retired}":`), `${retired} ceiling must stay deleted (file is in budget)`);
  }
  for (const home of [
    "scripts/operator/tooling/cli-redact.ts",
    "scripts/operator/tooling/cli-dto.ts",
    "src/features/delivery/infrastructure/cr-graph/cr-actors.ts",
    "src/features/delivery/infrastructure/cr-graph/cr-intake-stages.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its extraction`);
  }
});

test("slice 6ad: audit/dispatch extractions in budget; ceilings stay deleted", () => {
  const sizes = repoFile("scripts/architecture/legacy-sizes.mjs");
  for (const retired of [
    "src/features/audit/infrastructure/audit.ts",
    "src/features/delegation/infrastructure/dispatch.ts",
  ]) {
    assert.ok(!sizes.includes(`"${retired}":`), `${retired} ceiling must stay deleted (file is in budget)`);
  }
  for (const home of [
    "src/features/audit/infrastructure/audit-normalise.ts",
    "src/features/audit/infrastructure/audit-trail-load.ts",
    "src/features/delegation/infrastructure/dispatch-contract.ts",
    "src/features/delegation/infrastructure/dispatch-child.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its extraction`);
  }
});

test("slice 6ae: orchestrator/async extractions in budget; ceilings stay deleted", () => {
  const sizes = repoFile("scripts/architecture/legacy-sizes.mjs");
  for (const retired of [
    "src/features/tooling/infrastructure/orchestrator.ts",
    "src/features/delivery/infrastructure/async/tasks.ts",
  ]) {
    assert.ok(!sizes.includes(`"${retired}":`), `${retired} ceiling must stay deleted (file is in budget)`);
  }
  for (const home of [
    "src/features/tooling/infrastructure/orchestrator-types.ts",
    "src/features/tooling/infrastructure/orchestrator-execution.ts",
    "src/features/tooling/infrastructure/orchestrator-approvals.ts",
    "src/features/delivery/infrastructure/async/async-kernel.ts",
    "src/features/delivery/infrastructure/async/async-admission.ts",
    "src/features/delivery/infrastructure/async/async-child-settlement.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its extraction`);
  }
});

test("slice 6af: deepagent-reports/ai-call-format extractions in budget; ceilings stay deleted", () => {
  const sizes = repoFile("scripts/architecture/legacy-sizes.mjs");
  for (const retired of [
    "src/features/delegation/infrastructure/deepagent-reports.ts",
    "src/features/telemetry/domain/ai-call-format.ts",
  ]) {
    assert.ok(!sizes.includes(`"${retired}":`), `${retired} ceiling must stay deleted (file is in budget)`);
  }
  for (const home of [
    "src/features/delegation/infrastructure/deepagent-report-briefs.ts",
    "src/features/delegation/infrastructure/deepagent-report-candidates.ts",
    "src/features/delegation/infrastructure/deepagent-report-specialist-assembly.ts",
    "src/features/telemetry/domain/ai-call-vocab.ts",
    "src/features/telemetry/domain/ai-call-dto.ts",
    "src/features/telemetry/domain/ai-call-usage.ts",
    "src/features/telemetry/domain/ai-call-redaction.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its extraction`);
  }
});

test("slice 6ag: scene factory split in budget; ceiling stays deleted", () => {
  const sizes = repoFile("scripts/architecture/legacy-sizes.mjs");
  assert.ok(!sizes.includes('"src/features/workspace/ui/office/scene.ts":'), "scene.ts ceiling must stay deleted (file is in budget)");
  for (const home of [
    "src/features/workspace/ui/office/scene-setup.ts",
    "src/features/workspace/ui/office/scene-micro-sim.ts",
    "src/features/workspace/ui/office/scene-bot-update.ts",
    "src/features/workspace/ui/office/scene-frame.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its extraction`);
  }
});

test("slice 6ah: project-delegation split in budget; ceilings reach zero", () => {
  const sizes = repoFile("scripts/architecture/legacy-sizes.mjs");
  assert.ok(!sizes.includes('"src/features/delegation/infrastructure/project-delegation.ts":'), "project-delegation ceiling must stay deleted (file is in budget)");
  for (const home of [
    "src/features/delegation/infrastructure/project-delegation-plan.ts",
    "src/features/delegation/infrastructure/project-delegation-load.ts",
    "src/features/delegation/infrastructure/project-delegation-agent.ts",
    "src/features/delegation/infrastructure/project-delegation-documents.ts",
    "src/features/delegation/infrastructure/project-delegation-graph.ts",
    "src/features/delegation/infrastructure/project-delegation-lifecycle.ts",
  ]) {
    assert.ok(exists(home), `${home} must carry its extraction`);
  }
});

test("slice 7a (WP7): redactMemory/VirtualFsPrincipal edges retired; baseline shrinks", () => {
  const edges = repoFile("scripts/architecture/legacy-edges.json");
  assert.ok(!edges.includes("report-guard.ts"), "report-guard platform-not-up edge must stay retired");
  assert.ok(!edges.includes("composite-backend.ts"), "composite-backend cycle edge must stay retired");
  assert.ok(exists("src/shared/redaction.ts"), "shared/redaction.ts must carry the moved primitives");
  const guard = repoFile("src/platform/ai/report-guard.ts");
  assert.ok(!guard.includes("features/delivery"), "report-guard must not import delivery infrastructure");
  const versioned = repoFile("src/features/delivery/infrastructure/versioned.ts");
  assert.ok(!versioned.includes("composite-backend"), "versioned must not import composite-backend");
});

test("slice 7b (WP7): mcp cycle retired via agent-identity leaf", () => {
  const edges = repoFile("scripts/architecture/legacy-edges.json");
  assert.ok(!edges.includes("mcp-auth.ts"), "mcp-auth cycle edge must stay retired");
  assert.ok(exists("src/features/tooling/infrastructure/mcp-agent-identity.ts"), "identity leaf must carry the extraction");
  const oauth = repoFile("src/features/tooling/infrastructure/mcp-oauth.ts");
  assert.ok(!oauth.includes('from "./mcp-auth"'), "mcp-oauth must not import mcp-auth");
});

test("slice 7c (WP7): span-context homed in platform; transcript/model types repointed", () => {
  const edges = repoFile("scripts/architecture/legacy-edges.json");
  assert.ok(!edges.includes("span-context"), "span-context edge must stay retired");
  assert.ok(!edges.includes("provider-transcript"), "provider-transcript edge must stay retired");
  assert.ok(exists("src/platform/ai/span-context.ts"), "platform span-context must carry the store");
  assert.ok(!exists("src/ai/tracing/span-context.ts"), "ai span-context must stay deleted (single ALS instance)");
  const model = repoFile("src/platform/ai/provider-model.ts");
  assert.ok(model.includes('from "@/platform/ai/gateway"'), "provider-model types must come from platform gateway");
  assert.ok(model.includes('from "@/platform/ai/span-context"'), "provider-model must read the platform span store");
});

test("slice 7d (WP7): callProviderTurn injected; provider-model leaves the baseline", () => {
  const edges = repoFile("scripts/architecture/legacy-edges.json");
  assert.ok(!edges.includes("provider-model.ts"), "provider-model edge must stay retired");
  const model = repoFile("src/platform/ai/provider-model.ts");
  assert.ok(!model.includes("@/ai/model/gateway"), "provider-model must not import the ai facade");
  assert.ok(model.includes("this.config.callProviderTurn"), "turn call must go through the injected dep");
  for (const site of [
    "src/features/meetings/infrastructure/deepagent/meeting-subagents.ts",
    "src/features/delivery/infrastructure/deepagent/report-graph.ts",
  ]) {
    assert.ok(repoFile(site).includes("callProviderTurn"), `${site} must inject the bound turn call`);
  }
});

test("slice 7e (WP7): knowledge/projects seeds homed in features; bootstrap in workspace", () => {
  const edges = repoFile("scripts/architecture/legacy-edges.json");
  assert.ok(!edges.includes("seed/knowledge.ts"), "knowledge seed edge must stay retired");
  assert.ok(!edges.includes("seed/lifecycle.ts"), "lifecycle seed edge must stay retired");
  assert.ok(!edges.includes("seed/sprints.ts"), "sprints seed edge must stay retired");
  assert.ok(!exists("src/platform/db/seed/knowledge.ts"), "platform knowledge seed must stay deleted");
  assert.ok(exists("src/features/knowledge/infrastructure/knowledge-seed.ts"), "knowledge seed must live in feature infra");
  assert.ok(exists("src/features/projects/infrastructure/lifecycle-seed.ts"), "lifecycle seed must live in feature infra");
  assert.ok(exists("src/features/projects/infrastructure/sprint-seed.ts"), "sprint seed must live in feature infra");
  assert.ok(!exists("src/platform/db/bootstrap.ts"), "platform bootstrap must stay deleted (composition lives in workspace)");
  const boot = repoFile("src/features/workspace/infrastructure/bootstrap.ts");
  assert.ok(boot.includes("workspaceBootstrapRepository"), "workspace binding must keep its shape");
  const cleanStart = repoFile("src/features/workspace/infrastructure/clean-start.ts");
  assert.ok(cleanStart.includes('from "../server/seed-actions"'), "clean-start must reset via the workspace seam");
});

test("slice 7f (WP7): seed index retired; legacy baseline empty; platform holds primitives only", () => {
  const edges = JSON.parse(repoFile("scripts/architecture/legacy-edges.json"));
  for (const [rule, sources] of Object.entries(edges)) {
    assert.deepEqual(sources, {}, `${rule} baseline must stay empty (burn-down complete)`);
  }
  assert.ok(!exists("src/platform/db/seed/index.ts"), "platform seed index must stay deleted");
  assert.ok(exists("src/platform/db/seed/core.ts"), "generic seed primitives must remain in platform");
  assert.ok(exists("src/features/workspace/infrastructure/demo-seed.ts"), "demo seed must live in workspace infra");
  assert.ok(exists("src/features/workspace/infrastructure/department-backfill.ts"), "department backfill must live in workspace infra");
  assert.ok(exists("src/features/finance/infrastructure/seed.ts"), "finance seed must live in finance infra");
  for (const gone of [
    "src/platform/db/seed/demo.ts",
    "src/platform/db/seed/demo-data.ts",
    "src/platform/db/seed/finance.ts",
    "src/platform/db/seed/master-data.ts",
  ]) {
    assert.ok(!exists(gone), `${gone} must stay deleted`);
  }
  const memo = repoFile("src/features/workspace/infrastructure/seed-memo.ts");
  assert.ok(memo.includes("resetDemoSeedMemo") && memo.includes("resetFinanceMemo") && memo.includes("resetContextsMemo") && memo.includes("resetSprintsMemo"), "seed-memo must aggregate every feature reset");
});

test("slice 7g (WP7 closeout): structured ledger present; CR fully ticked", () => {
  const ledgerPath = "docs/change-requests/20261224T000000Z-clean-code-architecture-migration-ledger.md";
  assert.ok(exists(ledgerPath), "slice ledger must exist");
  const ledger = repoFile(ledgerPath);
  assert.ok(ledger.includes("0 warnings"), "ledger must record the empty-baseline gate result");
  assert.ok(ledger.includes("Slice ledger"), "ledger must carry the per-slice index");
  const cr = repoFile("docs/change-requests/20261224T000000Z-clean-code-architecture-migration.md");
  assert.ok(cr.includes("**Status:** Complete"), "CR status must record completion");
  assert.ok(!/- \[ \] \*\*WP/.test(cr), "no work package may remain unchecked at closeout");
  assert.ok(!cr.includes("- [ ]"), "no acceptance/approval checkbox may remain unchecked at closeout");
});
