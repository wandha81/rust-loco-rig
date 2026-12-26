import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/**
 * WP4 UI dependency + route-contract guards (dependency-free source checks,
 * in the spirit of the WP1 tools route-contract test).
 *
 * The generic `components/ui` barrel must stay free of feature metadata:
 * `BotAvatar` (agents), activity meta (workspace), project health/task-status
 * meta (projects) live with their owning features, and `LiveRefresh` is a
 * generic primitive. Staff page-server -> view contracts live at
 * `app/(staff)/page-contracts.ts` — an app-layer boundary file, not a
 * `shared` type hub — and must not import from components.
 */

function repoFile(path) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

function sourceFiles(dir) {
  if (!existsSync(join(process.cwd(), dir))) return [];
  const out = [];
  for (const entry of readdirSync(join(process.cwd(), dir))) {
    const path = join(dir, entry);
    if (statSync(join(process.cwd(), path)).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.tsx?$/.test(entry)) out.push(path);
  }
  return out;
}

test("generic UI primitives carry no feature metadata", () => {
  assert.equal(existsSync("src/components/ui.tsx"), false, "legacy ui.tsx must stay split");
  for (const file of sourceFiles("src/components/ui")) {
    const source = repoFile(file);
    assert.ok(!source.includes("AgentRosterDTO"), `${file} must not reference the legacy DTO hub`);
    assert.ok(!source.includes("@/features/"), `${file} must not import a feature`);
    assert.ok(!source.includes("BotAvatar"), `${file} must not own the agent avatar`);
    assert.ok(!source.includes("ACTIVITY_META"), `${file} must not own workspace activity meta`);
    assert.ok(!source.includes("HEALTH_META"), `${file} must not own project health meta`);
  }
});

test("feature-owned UI pieces live with their features", () => {
  assert.ok(existsSync("src/features/agents/ui/BotAvatar.tsx"), "BotAvatar belongs to agents UI");
  const bot = repoFile("src/features/agents/ui/BotAvatar.tsx");
  assert.ok(bot.includes("AgentRosterDTO"), "BotAvatar must use the agents roster DTO");
  assert.ok(!bot.includes("@/lib/types"), "BotAvatar must not import the legacy DTO hub");

  assert.ok(existsSync("src/features/projects/ui/health-badge.tsx"));
  assert.ok(existsSync("src/features/workspace/ui/activity-meta.ts"));
  assert.ok(repoFile("src/features/workspace/ui/activity-meta.ts").includes("ACTIVITY_META"));
  assert.ok(!repoFile("src/features/projects/ui/health-badge.tsx").includes("@/lib/types"));
});

test("staff page view models are feature-owned props, never an app/shared hub (WP4 slices 4b+4c)", () => {
  // Slice 4a placed the aggregate at app/(staff)/page-contracts.ts; slices 4b/4c
  // distributed every interface to its owning feature's ui tree (features must
  // not import the app layer), so the aggregate file is gone entirely.
  assert.equal(existsSync("src/components/staff-page-contracts.ts"), false);
  assert.equal(existsSync("src/app/(staff)/page-contracts.ts"), false);
  assert.equal(existsSync("src/shared/page-contracts.ts"), false);
  const propsFiles = [
    "src/features/knowledge/ui/context-console-props.ts",
    "src/features/agents/ui/agent-console-props.ts",
    "src/features/agents/ui/enterprise-lifecycle-props.ts",
    "src/features/projects/ui/dashboard-props.ts",
    "src/features/projects/ui/management/management-props.ts",
    "src/features/workspace/ui/office/office-props.ts",
    "src/features/workspace/ui/guide/guide-props.ts",
  ];
  for (const path of propsFiles) {
    assert.ok(existsSync(path), `${path} must own its workspace props`);
  }
  for (const file of sourceFiles("src/features")) {
    const source = repoFile(file);
    assert.ok(!/from\s+"[^"]*page-contracts"/.test(source), `${file} must not import the retired page-contracts aggregate`);
    assert.ok(!source.includes('from "@/app/'), `${file} (feature code) must not import the app layer`);
  }
});

test("WP4 slice 4c: src/components holds only generic ui/ and layout/", () => {
  assert.deepEqual(readdirSync("src/components").sort(), ["layout", "ui"]);
  const landed = [
    "src/features/agents/ui/AgentsConsole.tsx",
    "src/features/audit/ui/AiCallsConsole.tsx",
    "src/features/knowledge/ui/ContextConstructionView.tsx",
    "src/features/projects/ui/DashboardView.tsx",
    "src/features/projects/ui/management/ManagementDashboard.tsx",
    "src/features/delegation/ui/DelegationCockpit.tsx",
    "src/features/delivery/ui/PhaseGatePanel.tsx",
    "src/features/employee/ui/ModWorkspaceConsole.tsx",
    "src/features/workspace/ui/guide/GuideView.tsx",
    "src/features/meetings/ui/MeetingComposer.tsx",
    "src/features/workspace/ui/office/OfficeView.tsx",
    "src/features/workspace/ui/office/scene.ts",
    "src/features/workspace/ui/organization/OrganizationView.tsx",
    "src/features/tour/ui/TourView.tsx",
    "src/features/workspace/ui/visitors/VisitorsView.tsx",
  ];
  for (const path of landed) {
    assert.ok(existsSync(path), `${path} must exist after slice 4c`);
  }
  const stale = [
    "@/components/agents/",
    "@/components/ai-calls/",
    "@/components/context-construction/",
    "@/components/dashboard/",
    "@/components/employee/",
    "@/components/guide/",
    "@/components/management/",
    "@/components/meetings/",
    "@/components/office/",
    "@/components/org/",
    "@/components/tour/",
    "@/components/visitors/",
    "@/app/(staff)/page-contracts",
  ];
  for (const file of [...sourceFiles("src/app"), ...sourceFiles("src/components"), ...sourceFiles("src/features")]) {
    const source = repoFile(file);
    for (const needle of stale) {
      assert.ok(!source.includes(needle), `${file} still imports ${needle} (retired in slice 4c)`);
    }
  }
});

test("WP4 slice 4b: moved component trees live in their feature ui trees", () => {
  const movedAway = [
    "src/components/AppShell.tsx",
    "src/components/ThemeSwitcher.tsx",
    "src/components/auth",
    "src/components/hitl",
    "src/components/tool-approvals",
    "src/components/delegations",
    "src/components/risk",
    "src/components/telemetry",
    "src/components/notifications",
    "src/components/visual-guide",
    "src/components/workflow",
    "src/components/skills",
    "src/components/contexts",
    "src/components/finance",
    "src/components/staffing",
    "src/components/audit",
    "src/components/ai-calls/SpanWaterfall.tsx",
    "src/components/office/ToolsLauncher.tsx",
  ];
  for (const path of movedAway) {
    assert.equal(existsSync(path), false, `${path} must have moved in slice 4b`);
  }

  const landed = [
    "src/components/layout/AppShell.tsx",
    "src/components/layout/ThemeSwitcher.tsx",
    "src/features/identity/ui/LoginForm.tsx",
    "src/features/approvals/ui/HitlDialog.tsx",
    "src/features/approvals/ui/ToolApprovalDecision.tsx",
    "src/features/delegation/ui/CockpitLifecycleGate.tsx",
    "src/features/delivery/ui/ProjectionPanel.tsx",
    "src/features/telemetry/ui/TraceViewer.tsx",
    "src/features/telemetry/ui/SpanWaterfall.tsx",
    "src/features/tooling/ui/ToolsLauncher.tsx",
    "src/features/notifications/ui/NotificationsView.tsx",
    "src/features/visual-guide/ui/VisualGuideView.tsx",
    "src/features/workflows/ui/WorkflowView.tsx",
    "src/features/knowledge/ui/SkillsConsole.tsx",
    "src/features/knowledge/ui/ContextsConsole.tsx",
    "src/features/knowledge/ui/context-console-props.ts",
    "src/features/finance/ui/FinanceConsole.tsx",
    "src/features/workspace/ui/staffing/StaffingView.tsx",
    "src/features/audit/ui/ApprovalChannelEvents.tsx",
  ];
  for (const path of landed) {
    assert.ok(existsSync(path), `${path} must exist after slice 4b`);
  }

  // No stale specifiers and no feature-ui -> app imports (features-not-up).
  const stale = [
    "@/components/auth/",
    "@/components/hitl/",
    "@/components/tool-approvals/",
    "@/components/delegations/",
    "@/components/risk/",
    "@/components/telemetry/",
    "@/components/notifications/",
    "@/components/visual-guide/",
    "@/components/workflow/",
    "@/components/skills/",
    "@/components/contexts/",
    "@/components/finance/",
    "@/components/staffing/",
    "@/components/audit/",
    "@/components/ai-calls/SpanWaterfall",
    "@/components/office/ToolsLauncher",
    "@/components/AppShell",
    "@/components/ThemeSwitcher",
  ];
  for (const file of [...sourceFiles("src/app"), ...sourceFiles("src/components"), ...sourceFiles("src/features")]) {
    const source = repoFile(file);
    for (const needle of stale) {
      assert.ok(!source.includes(needle), `${file} still imports ${needle} (moved in slice 4b)`);
    }
    if (file.includes("/ui/")) {
      assert.ok(!source.includes("@/app/"), `${file} (feature UI) must not import the app layer`);
    }
  }
});

test("WP4 slice 4d: chat/notification DTOs are feature-owned; finance forwards retired", () => {
  assert.ok(existsSync("src/features/chat/domain/chat-dto.ts"));
  assert.ok(existsSync("src/features/notifications/domain/inbox-types.ts"));
  assert.ok(repoFile("src/features/chat/domain/chat-dto.ts").includes("interface ChatMessageDTO"));
  assert.ok(repoFile("src/features/notifications/domain/inbox-types.ts").includes("NOTIFICATION_CATEGORIES"));

  const hub = existsSync("src/lib/types.ts") ? repoFile("src/lib/types.ts") : "";
  for (const retired of [
    "interface ChatMessageDTO",
    "interface ChatSessionDTO",
    "interface NotificationDTO",
    "const NOTIFICATION_CATEGORIES",
    'from "@/features/finance";\n\nexport type', // finance compat-forward block shape (guarded below by symbols)
  ]) {
    assert.ok(!hub.includes(retired), `lib/types must no longer define/export ${retired.trim()}`);
  }
  assert.ok(!hub.includes("FINANCE_CATEGORIES"), "lib/types must not forward finance vocabulary");

  const migrated = [
    "ChatMessageDTO", "ChatVerifiedDecision", "ChatDecisionContextDTO",
    "ChatSessionDTO", "ChatSessionViewDTO",
    "NOTIFICATION_CATEGORIES", "NotificationCategory", "NOTIFICATION_CATEGORY_LABEL",
    "NotificationDTO", "InboxFilter",
    "FINANCE_CATEGORIES", "FINANCE_CATEGORY_LABEL", "REVENUE_STREAMS", "REVENUE_STREAM_LABEL",
    "FinanceCategory", "FinanceEntryDTO", "FinanceProjectHealth", "FinanceProjectLineDTO",
    "FinanceReportDTO", "FinanceTotalsDTO", "FinanceView", "ProjectBudgetDTO",
    "RevenueEntryDTO", "RevenueStream",
  ];
  const importRe = /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*"(@\/lib\/types|\.\/types)"/g;
  for (const file of [...sourceFiles("src/app"), ...sourceFiles("src/components"), ...sourceFiles("src/features"), ...sourceFiles("src/lib")]) {
    const source = repoFile(file);
    for (const match of source.matchAll(importRe)) {
      // ./types inside src/lib is the hub; ./types inside a feature domain dir is own-domain, skip those.
      if (match[2] === "./types" && !file.startsWith("src/lib/")) continue;
      for (const name of migrated) {
        assert.ok(!match[1].includes(name), `${file} still imports ${name} from the lib/types hub`);
      }
    }
  }
});

test("WP4 slice 4e: skill/context DTOs are knowledge-owned", () => {
  assert.ok(existsSync("src/features/knowledge/domain/knowledge-dto.ts"));
  assert.ok(repoFile("src/features/knowledge/domain/knowledge-dto.ts").includes("interface SkillDTO"));
  assert.ok(repoFile("src/features/knowledge/domain/knowledge-dto.ts").includes("interface ContextDocumentDTO"));
  assert.ok(repoFile("src/features/knowledge/domain/knowledge-dto.ts").includes("interface SharedContextDTO"));

  const hub = existsSync("src/lib/types.ts") ? repoFile("src/lib/types.ts") : "";
  for (const retired of ["interface SkillDTO", "interface ContextDocumentDTO", "interface SharedContextDTO"]) {
    assert.ok(!hub.includes(retired), `lib/types must no longer define ${retired}`);
  }

  const migrated = ["SkillDTO", "ContextDocumentDTO", "SharedContextDTO"];
  const importRe = /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*"(@\/lib\/types|\.\/types|\.\.\/\.\.\/types)"/g;
  for (const file of [...sourceFiles("src/app"), ...sourceFiles("src/components"), ...sourceFiles("src/features"), ...sourceFiles("src/lib")]) {
    const source = repoFile(file);
    for (const match of source.matchAll(importRe)) {
      if (match[2] !== "@/lib/types" && !file.startsWith("src/lib/")) continue;
      for (const name of migrated) {
        assert.ok(!match[1].includes(name), `${file} still imports ${name} from the lib/types hub`);
      }
    }
  }
});

test("WP4 slice 4f: audit vocabulary and approval DTOs are feature-owned; RemoteChannel is shared", () => {
  assert.ok(existsSync("src/features/audit/domain/audit-dto.ts"));
  assert.ok(existsSync("src/features/approvals/domain/approval-dto.ts"));
  assert.ok(repoFile("src/features/audit/domain/audit-dto.ts").includes("AUDIT_SOURCES"));
  assert.ok(repoFile("src/features/approvals/domain/approval-dto.ts").includes("interface ApprovalRequestDTO"));
  assert.ok(repoFile("src/shared/remote-execution.ts").includes("export type RemoteChannel"));
  assert.ok(repoFile("src/features/notifications/domain/inbox-types.ts").includes("interface NotificationLogDTO"));

  const hub = existsSync("src/lib/types.ts") ? repoFile("src/lib/types.ts") : "";
  for (const retired of [
    "AUDIT_SOURCES", "AuditEntryDTO", "RetentionOverviewDTO", "retentionLabel",
    "ApprovalRequestDTO", "RemoteExecutionJobDTO", "NotificationLogDTO",
    'export type RemoteChannel',
  ]) {
    assert.ok(!hub.includes(retired), `lib/types must no longer define ${retired}`);
  }

  const migrated = [
    "RemoteChannel", "ApprovalStatus", "ExecutionStatus", "ApprovalRequestDTO",
    "NotificationLogDTO", "RemoteExecutionJobDTO",
    "AUDIT_SOURCES", "AuditSource", "AUDIT_SOURCE_LABEL", "AUDIT_STATES", "AuditState",
    "AUDIT_STATE_LABEL", "RETENTION_WINDOWS", "RetentionWindow", "RETENTION_DEFAULT_DAYS",
    "retentionLabel", "RetentionTrailDTO", "AuditRetentionRunDTO", "RetentionOverviewDTO",
    "AuditEntryDTO", "AuditQuery", "AuditActorOptionDTO", "AuditActorPageDTO", "AuditPageDTO",
  ];
  const importRe = /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*"([^"]+)";/g;
  for (const file of [...sourceFiles("src/app"), ...sourceFiles("src/components"), ...sourceFiles("src/features"), ...sourceFiles("src/lib")]) {
    const source = repoFile(file);
    for (const match of source.matchAll(importRe)) {
      const spec = match[2];
      const isHub = spec === "@/lib/types"
        || (file.startsWith("src/lib/") && spec.endsWith("/types"));
      if (!isHub) continue;
      for (const name of migrated) {
        assert.ok(!match[1].includes(name), `${file} still imports ${name} from the lib/types hub`);
      }
    }
  }
});

test("WP4 slice 4g: project DTOs are projects-owned; phase vocabulary is shared", () => {
  assert.ok(existsSync("src/features/projects/domain/project-dto.ts"));
  assert.ok(existsSync("src/shared/sdlc.ts"));
  assert.ok(repoFile("src/features/projects/domain/project-dto.ts").includes("interface ProjectDTO"));
  assert.ok(repoFile("src/shared/sdlc.ts").includes("export type SdlcPhaseKey"));
  assert.equal(existsSync("src/lib/sdlc.ts"), false, "lib/sdlc.ts must stay deleted (phase vocabulary consolidated in shared)");

  const hub = existsSync("src/lib/types.ts") ? repoFile("src/lib/types.ts") : "";
  for (const retired of [
    "interface ProjectDTO", "interface TaskDTO", "interface SprintDTO",
    "TASK_STATUS_LABEL", "export type Health", "interface ProjectPhaseDTO",
  ]) {
    assert.ok(!hub.includes(retired), `lib/types must no longer define ${retired}`);
  }

  const migrated = [
    "Health", "StatusRequestState", "ReportKind", "ProjectAction", "TASK_STATUS_LABEL",
    "TaskDTO", "SprintSnapshotDTO", "SprintDTO", "ScrumNoteDTO", "PhaseReportDTO",
    "ProjectPhaseDTO", "ProjectStatusRequestDTO", "ProjectActivityDTO", "ProjectDTO",
  ];
  const importRe = /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*"([^"]+)";/g;
  for (const file of [...sourceFiles("src/app"), ...sourceFiles("src/components"), ...sourceFiles("src/features"), ...sourceFiles("src/lib")]) {
    const source = repoFile(file);
    for (const match of source.matchAll(importRe)) {
      const spec = match[2];
      const isHub = spec === "@/lib/types"
        || (file.startsWith("src/lib/") && spec.endsWith("/types"));
      if (!isHub) continue;
      for (const name of migrated) {
        assert.ok(!match[1].includes(name), `${file} still imports ${name} from the lib/types hub`);
      }
    }
    assert.ok(!source.includes('import("@/lib/types")'), `${file} still uses inline lib/types imports`);
  }
});

test("slice 4h: agents/provider vocabulary lives in feature/shared homes, not the lib/types hub", () => {
  const moved = ["AgentDTO", "TourAgentDTO", "PROVIDERS", "PROVIDER_LABEL", "HEADER_VALUE_MODE_LABEL", "TIER_LABEL"];
  const importPattern = /^\s*import[\s\S]*?from\s+"([^"]+)"/gm;
  for (const file of sourceFiles("src")) {
    if (file === "src/lib/types.ts") continue;
    const source = repoFile(file);
    for (const match of source.matchAll(importPattern)) {
      const spec = match[1];
      const isHub = spec === "@/lib/types"
        || (file.startsWith("src/lib/") && spec.endsWith("/types"));
      if (!isHub) continue;
      for (const name of moved) {
        assert.ok(!match[1].includes(name), `${file} still imports ${name} from the lib/types hub`);
      }
    }
    assert.ok(!source.includes('import("@/lib/types")'), `${file} still uses inline lib/types imports`);
  }
  const tier = repoFile("src/features/agents/ui/tier-label.ts");
  assert.ok(tier.includes("TIER_LABEL"), "TIER_LABEL must live in the agents ui leaf");
});

test("slice 4i: tooling vocabulary and meeting DTOs live in shared/feature homes, not the lib/types hub", () => {
  const moved = ["TOOL_SOURCES", "TOOL_REQUEST_STATUSES", "TOOL_REQUEST_STATUS_LABEL", "ToolRequestStatus", "MeetingDTO", "LiveMeeting", "MeetingLine"];
  const importPattern = /^\s*import[\s\S]*?from\s+"([^"]+)"/gm;
  for (const file of sourceFiles("src")) {
    if (file === "src/lib/types.ts") continue;
    const source = repoFile(file);
    for (const match of source.matchAll(importPattern)) {
      const spec = match[1];
      const isHub = spec === "@/lib/types"
        || (file.startsWith("src/lib/") && spec.endsWith("/types"));
      if (!isHub) continue;
      for (const name of moved) {
        assert.ok(!match[1].includes(name), `${file} still imports ${name} from the lib/types hub`);
      }
    }
    assert.ok(!source.includes('import("@/lib/types")'), `${file} still uses inline lib/types imports`);
  }
  const tooling = repoFile("src/shared/tooling.ts");
  assert.ok(tooling.includes("TOOL_REQUEST_STATUS_LABEL"), "tooling consts must live in shared/tooling");
  const meetings = repoFile("src/features/meetings/domain/meeting-dto.ts");
  assert.ok(meetings.includes("MeetingDTO"), "meeting DTOs must live in the meetings domain");
});

test("slice 4j: enterprise vocabulary is consolidated in the workspace domain, not the lib/types hub", () => {
  const moved = ["EnterpriseMode", "EnterpriseScope", "EnterpriseResetDTO"];
  const importPattern = /^\s*import[\s\S]*?from\s+"([^"]+)"/gm;
  for (const file of sourceFiles("src")) {
    if (file === "src/lib/types.ts") continue;
    const source = repoFile(file);
    for (const match of source.matchAll(importPattern)) {
      const spec = match[1];
      const isHub = spec === "@/lib/types"
        || (file.startsWith("src/lib/") && spec.endsWith("/types"));
      if (!isHub) continue;
      for (const name of moved) {
        assert.ok(!match[1].includes(name), `${file} still imports ${name} from the lib/types hub`);
      }
    }
    assert.ok(!source.includes('import("@/lib/types")'), `${file} still uses inline lib/types imports`);
  }
  const enterprise = repoFile("src/features/workspace/domain/enterprise-types.ts");
  assert.ok(enterprise.includes("ENTERPRISE_SCOPES"), "enterprise scopes must live in the workspace domain");
});

test("slice 4k: delegation DTOs live in the delegation domain, not the lib/types hub", () => {
  const moved = ["ProjectDelegationStepBriefDTO", "ProjectDelegationRunStatus", "ProjectDelegationBriefDTO", "DelegationNodeRuntime", "DelegationCheckpointDTO", "DelegationToolCallDTO", "DelegationArtifactDTO", "DelegationTraceSpanDTO"];
  const importPattern = /^\s*import[\s\S]*?from\s+"([^"]+)"/gm;
  for (const file of sourceFiles("src")) {
    if (file === "src/lib/types.ts") continue;
    const source = repoFile(file);
    for (const match of source.matchAll(importPattern)) {
      const spec = match[1];
      const isHub = spec === "@/lib/types"
        || (file.startsWith("src/lib/") && spec.endsWith("/types"));
      if (!isHub) continue;
      for (const name of moved) {
        assert.ok(!match[1].includes(name), `${file} still imports ${name} from the lib/types hub`);
      }
    }
    assert.ok(!source.includes('import("@/lib/types")'), `${file} still uses inline lib/types imports`);
  }
  const delegation = repoFile("src/features/delegation/domain/delegation-dto.ts");
  assert.ok(delegation.includes("DelegationCockpitDTO") === false, "cockpit aggregate stays hub-owned until workflow vocabulary placement is decided");
  assert.ok(delegation.includes("ProjectDelegationBriefDTO"), "delegation DTOs must live in the delegation domain");
});

test("slice 4l: AI-call vocabulary is telemetry-owned, not re-exported through the lib/types hub", () => {
  const movedPrefix = "AI_CALL_";
  const moved = ["AiCallWorkflow", "AiCallStatus", "AiCallErrorCategory", "AiCallUsageSource", "AiCallState", "AiCallPromptComponents", "AiCallSummaryDTO", "AiCallDetailDTO", "AiCallAggregateDTO", "AiCallFilters", "AiCallPageDTO", "AiCallObservabilitySettingsDTO", "isAiCallWorkflow", "isAiCallStatus", "isAiCallErrorCategory", "isAiCallUsageSource", "isAiCallState", "parseAiCallFilters"];
  const importPattern = /^\s*import[\s\S]*?from\s+"([^"]+)"/gm;
  for (const file of sourceFiles("src")) {
    if (file === "src/lib/types.ts") continue;
    const source = repoFile(file);
    for (const match of source.matchAll(importPattern)) {
      const spec = match[1];
      const isHub = spec === "@/lib/types"
        || (file.startsWith("src/lib/") && spec.endsWith("/types"));
      if (!isHub) continue;
      for (const name of moved) {
        assert.ok(!match[1].includes(name), `${file} still imports ${name} from the lib/types hub`);
      }
      assert.ok(!match[1].includes(movedPrefix), `${file} still imports an AI_CALL_* const from the lib/types hub`);
    }
    assert.ok(!source.includes('import("@/lib/types")'), `${file} still uses inline lib/types imports`);
  }
  const vocab = repoFile("src/features/telemetry/ui/ai-call-vocab.ts");
  assert.ok(vocab.includes("AI_CALL_STATUS_LABEL"), "AI-call vocabulary must live in the telemetry ui leaf");
});

test("slice 4m: forwarded vocabularies are imported from their owners, not the lib/types hub", () => {
  const moved = ["Priority", "ProjectKind", "ProjectPolicyDTO", "TASK_STATUSES", "TaskStatus", "HeaderValueMode", "ModelApiType", "ModelDTO", "ModelHeader", "Provider", "RequestOptionsDTO", "Tier", "Venue", "ScrumEntry", "DressCodeStyle", "DressCodeDTO", "DepartmentDTO", "OrganizationDTO", "VisitorDTO", "ActionResult"];
  const importPattern = /^\s*import[\s\S]*?from\s+"([^"]+)"/gm;
  for (const file of sourceFiles("src")) {
    if (file === "src/lib/types.ts") continue;
    const source = repoFile(file);
    for (const match of source.matchAll(importPattern)) {
      const spec = match[1];
      const isHub = spec === "@/lib/types"
        || (file.startsWith("src/lib/") && spec.endsWith("/types"));
      if (!isHub) continue;
      for (const name of moved) {
        assert.ok(!match[1].includes(name), `${file} still imports ${name} from the lib/types hub`);
      }
    }
    assert.ok(!source.includes('import("@/lib/types")'), `${file} still uses inline lib/types imports`);
  }
});

test("slice 4n: workflow format vocabulary lives in the workflows domain, not lib/workflow-format", () => {
  for (const file of sourceFiles("src")) {
    const source = repoFile(file);
    assert.ok(!source.includes('from "@/lib/workflow-format"'), `${file} still imports the workflow format from lib`);
    assert.ok(!source.includes('import("@/lib/workflow-format")'), `${file} still inline-imports the workflow format from lib`);
    if (file.startsWith("src/lib/") && file !== "src/lib/types.ts") {
      assert.ok(!source.includes('from "./workflow-format"'), `${file} still imports the workflow format relatively`);
    }
  }
  const format = repoFile("src/features/workflows/domain/workflow-format.ts");
  assert.ok(format.includes("export type WorkflowGraph"), "canonical workflow format must live in the workflows domain");
  const hub = existsSync("src/lib/types.ts") ? repoFile("src/lib/types.ts") : "";
  assert.ok(!hub.includes("lib/workflow-format"), "hub must not reference the old lib workflow format");
  const cockpit = repoFile("src/features/delegation/application/cockpit-dto.ts");
  assert.ok(cockpit.includes('import type { WorkflowGraph } from "@/features/workflows"'), "cockpit graph field must reference the workflows barrel");
});

test("slice 4o: DelegationCockpitDTO lives in delegation application, not the lib/types hub", () => {
  const importPattern = /^\s*import[\s\S]*?from\s+"([^"]+)"/gm;
  for (const file of sourceFiles("src")) {
    if (file === "src/lib/types.ts") continue;
    const source = repoFile(file);
    for (const match of source.matchAll(importPattern)) {
      const spec = match[1];
      const isHub = spec === "@/lib/types"
        || (file.startsWith("src/lib/") && spec.endsWith("/types"));
      if (!isHub) continue;
      assert.ok(!match[1].includes("DelegationCockpitDTO"), `${file} still imports DelegationCockpitDTO from the lib/types hub`);
    }
  }
  const cockpit = repoFile("src/features/delegation/application/cockpit-dto.ts");
  assert.ok(cockpit.includes("export interface DelegationCockpitDTO"), "cockpit DTO must live in delegation application");
  const hub = existsSync("src/lib/types.ts") ? repoFile("src/lib/types.ts") : "";
  assert.ok(!hub.includes("DelegationCockpitDTO"), "hub must no longer define DelegationCockpitDTO");
});

test("slice 4p: the Workspace aggregate lives in workspace application, not the lib/types hub", () => {
  const importPattern = /^\s*import[\s\S]*?from\s+"([^"]+)"/gm;
  for (const file of sourceFiles("src")) {
    if (file === "src/lib/types.ts") continue;
    const source = repoFile(file);
    for (const match of source.matchAll(importPattern)) {
      const spec = match[1];
      const isHub = spec === "@/lib/types"
        || (file.startsWith("src/lib/") && spec.endsWith("/types"));
      if (!isHub) continue;
      assert.ok(!match[1].includes("Workspace"), `${file} still imports Workspace from the lib/types hub`);
    }
  }
  const view = repoFile("src/features/workspace/application/workspace-view.ts");
  assert.ok(view.includes("export interface Workspace"), "Workspace must live in workspace application");
  const hub = existsSync("src/lib/types.ts") ? repoFile("src/lib/types.ts") : "";
  assert.ok(!hub.includes("interface Workspace"), "hub must no longer define Workspace");
});

test("slice 4q: verification vocabulary is retrieval/delivery-owned and the lib/types hub is deleted", () => {
  assert.ok(!existsSync("src/lib/types.ts"), "the lib/types hub must be deleted");
  assert.ok(!existsSync("src/lib/verification/types.ts"), "verification types must live in retrieval domain");
  assert.ok(!existsSync("src/lib/verification/verdict.ts"), "verdict rules must live in delivery domain");
  assert.ok(!existsSync("src/lib/verification/policy.ts"), "verification policy must live in retrieval domain");
  for (const file of sourceFiles("src")) {
    const source = repoFile(file);
    assert.ok(!source.includes('@/lib/verification/types'), `${file} still imports verification types from lib`);
    assert.ok(!source.includes('@/lib/verification/verdict'), `${file} still imports verdict rules from lib`);
    assert.ok(!source.includes('@/lib/verification/policy'), `${file} still imports verification policy from lib`);
    assert.ok(!source.includes('@/lib/types"'), `${file} still imports from the deleted lib/types hub`);
  }
  const dto = repoFile("src/features/delivery/application/verification-dto.ts");
  assert.ok(dto.includes("interface VerificationSnapshotDTO"), "verification DTOs must live in delivery application");
});

test("slice 4r: mermaid modules live in visual-guide layers, not src/lib", () => {
  for (const gone of ["src/lib/mermaid-client.ts", "src/lib/mermaid-config.ts", "src/lib/mermaid-diagram-format.ts", "src/lib/mermaid-diagrams.ts", "src/lib/mermaid-viewer.ts"]) {
    assert.ok(!existsSync(gone), `${gone} must be deleted`);
  }
  for (const file of sourceFiles("src")) {
    const source = repoFile(file);
    assert.ok(!source.includes('@/lib/mermaid-'), `${file} still imports a mermaid module from lib`);
  }
  assert.ok(repoFile("src/features/visual-guide/domain/diagram-format.ts").includes("normalizeMermaidDiagramInput"), "diagram format must live in visual-guide domain");
  assert.ok(repoFile("src/features/visual-guide/infrastructure/diagrams.ts").includes("listMermaidDiagrams"), "diagram persistence must live in visual-guide infrastructure");
  assert.ok(repoFile("src/features/visual-guide/ui/mermaid-client.ts").includes("renderMermaidSvg"), "mermaid client must live in visual-guide ui");
});

test("slice 4s: office scene prelude lives in dedicated modules, scene.ts stays the renderer facade", () => {
  const types = repoFile("src/features/workspace/ui/office/scene-types.ts");
  assert.ok(types.includes("export interface OfficeOptions"), "scene option contracts must live in scene-types");
  const pick = repoFile("src/features/workspace/ui/office/scene-pick.ts");
  assert.ok(pick.includes("export function resolvePick"), "screen picking must live in scene-pick");
  const palette = repoFile("src/features/workspace/ui/office/scene-palette.ts");
  assert.ok(palette.includes("export const C"), "scene palette must live in scene-palette");
  const scene = repoFile("src/features/workspace/ui/office/scene.ts");
  assert.ok(!scene.includes("export interface OfficeOptions"), "scene.ts must not redefine the option contracts");
  assert.ok(scene.includes('from "./scene-types"') || scene.includes('from "./scene-pick"'), "scene.ts must source the extracted prelude");
});

test("slice 4t: office building helpers live in scene-building, not inside createOffice", () => {
  const building = repoFile("src/features/workspace/ui/office/scene-building.ts");
  assert.ok(building.includes("export function createBuildingHelpers"), "building helpers factory must live in scene-building");
  assert.ok(building.includes("export type Paint"), "Paint must be exported from scene-building");
  const scene = repoFile("src/features/workspace/ui/office/scene.ts");
  assert.ok(scene.includes("createBuildingHelpers({ root, agents: opts.agents, agentDeskGroups, roomSeats })"), "scene must obtain helpers from the factory");
  assert.ok(!scene.includes("function laptopScreenTexture"), "scene must not redefine the building helpers");
});

test("slice 4u: office shell, furniture, persisted transforms and labels live in scene-* modules, not inside createOffice", () => {
  const shell = repoFile("src/features/workspace/ui/office/scene-shell.ts");
  assert.ok(shell.includes("export function buildOfficeShell"), "office shell factory must live in scene-shell");
  const furniture = repoFile("src/features/workspace/ui/office/scene-furniture.ts");
  assert.ok(furniture.includes("export function buildOfficeFurniture"), "office furniture factory must live in scene-furniture");
  const persisted = repoFile("src/features/workspace/ui/office/scene-persisted.ts");
  assert.ok(persisted.includes("export function buildPersistedFurniture"), "persisted furniture factory must live in scene-persisted");
  const labels = repoFile("src/features/workspace/ui/office/scene-labels.ts");
  assert.ok(labels.includes("export function buildOfficeLabels"), "office labels factory must live in scene-labels");
  const scene = repoFile("src/features/workspace/ui/office/scene.ts");
  assert.ok(scene.includes("buildOfficeShell({ root, scene, layout, helpers })"), "scene must obtain the shell from the factory");
  assert.ok(scene.includes("buildPersistedFurniture({"), "scene must obtain persisted furniture from the factory");
  assert.ok(!scene.includes("syncSceneTheme"), "scene must not redefine the shell theme sync");
  assert.ok(!scene.includes("const labels = document.createElement"), "scene must not redefine the DOM labels");
});

test("slice 4v: office bots, workstation, presence, walk and camera subsystems live in scene-* modules, not inside createOffice", () => {
  const bots = repoFile("src/features/workspace/ui/office/scene-bots.ts");
  assert.ok(bots.includes("export function createOfficeBots"), "bots factory must live in scene-bots");
  const workstation = repoFile("src/features/workspace/ui/office/scene-workstation.ts");
  assert.ok(workstation.includes("export function createWorkstation"), "workstation factory must live in scene-workstation");
  const presence = repoFile("src/features/workspace/ui/office/scene-presence.ts");
  assert.ok(presence.includes("export function createPresence"), "presence factory must live in scene-presence");
  const walk = repoFile("src/features/workspace/ui/office/scene-walk.ts");
  assert.ok(walk.includes("export function createEmployeeWalk"), "walk factory must live in scene-walk");
  const camera = repoFile("src/features/workspace/ui/office/scene-camera.ts");
  assert.ok(camera.includes("export function createCameraRig"), "camera factory must live in scene-camera");
  const scene = repoFile("src/features/workspace/ui/office/scene.ts");
  assert.ok(scene.includes("createOfficeBots({ root, layout, labels, opts, helpers })"), "scene must obtain bots from the factory");
  assert.ok(scene.includes("createCameraRig({"), "scene must obtain the camera rig from the factory");
  assert.ok(!scene.includes("function makeBot"), "scene must not redefine bot construction");
  assert.ok(!scene.includes("interface Bot {"), "scene must not redefine the Bot contract");
});

test("slice 4w: agents console sub-components live in dedicated modules, AgentsConsole stays the roster shell", () => {
  const catalogue = repoFile("src/features/agents/ui/ModelCatalogue.tsx");
  assert.ok(catalogue.includes("export function ModelCatalogue"), "model catalogue must live in ModelCatalogue");
  const row = repoFile("src/features/agents/ui/ModelRow.tsx");
  assert.ok(row.includes("export function ModelRow"), "model row must live in ModelRow");
  const vocab = repoFile("src/features/agents/ui/agent-console-vocab.ts");
  assert.ok(vocab.includes("export const DEFAULT_USER_AGENT"), "shared console vocabulary must live in agent-console-vocab");
  const consoleFile = repoFile("src/features/agents/ui/AgentsConsole.tsx");
  assert.ok(consoleFile.includes('from "./ModelCatalogue"') || consoleFile.includes('from "./ModelRow"'), "console must source the extracted sub-components");
  assert.ok(!consoleFile.includes("function ModelCatalogue"), "console must not redefine the model catalogue");
  assert.ok(!consoleFile.includes("function UserAgentCard"), "console must not redefine the user-agent card");
});

test("slice 4x: the agent editor decomposes into a hook and section components, AgentsConsole stays the roster shell", () => {
  const hook = repoFile("src/features/agents/ui/use-agent-editor.tsx");
  assert.ok(hook.includes("export function useAgentEditor"), "editor state hook must live in use-agent-editor");
  const shell = repoFile("src/features/agents/ui/AgentEditor.tsx");
  assert.ok(shell.includes("export function AgentEditor"), "editor shell must live in AgentEditor");
  const schedule = repoFile("src/features/agents/ui/AgentEditorSchedule.tsx");
  assert.ok(schedule.includes("export function AgentEditorSchedule"), "schedule section must live in AgentEditorSchedule");
  const consoleFile = repoFile("src/features/agents/ui/AgentsConsole.tsx");
  assert.ok(consoleFile.includes('from "./AgentEditor"'), "console must source the extracted editor");
  assert.ok(!consoleFile.includes("function Editor("), "console must not define the editor form");
});

test("slice 4y: office panels split into per-panel modules", () => {
  const guard = repoFile("src/features/workspace/ui/office/GuardPanel.tsx");
  assert.ok(guard.includes("export function GuardPanel"), "guard panel must live in GuardPanel");
  const scrum = repoFile("src/features/workspace/ui/office/ScrumPanel.tsx");
  assert.ok(scrum.includes("export function ScrumPanel"), "scrum panel must live in ScrumPanel");
  const shared = repoFile("src/features/workspace/ui/office/panel-shared.tsx");
  assert.ok(shared.includes("export function PanelHeader"), "panel header must live in panel-shared");
  const chat = repoFile("src/features/workspace/ui/office/ChatPanel.tsx");
  assert.ok(chat.includes("export function ChatPanel"), "chat panel must live in ChatPanel (completed in 4z)");
  assert.ok(!existsSync("src/features/workspace/ui/office/panels.tsx"), "panels.tsx must be deleted once every panel has its own module");
});

test("slice 4z: ChatPanel decomposes into hooks and sections, panels.tsx is deleted", () => {
  assert.ok(!existsSync("src/features/workspace/ui/office/panels.tsx"), "panels.tsx must stay deleted once every panel has its own module");
  const hook = repoFile("src/features/workspace/ui/office/use-chat-panel.tsx");
  assert.ok(hook.includes("export function useChatPanel"), "chat state hook must live in use-chat-panel");
  const actions = repoFile("src/features/workspace/ui/office/use-chat-actions.ts");
  assert.ok(actions.includes("export function useChatActions"), "chat actions hook must live in use-chat-actions");
  const storage = repoFile("src/features/workspace/ui/office/chat-panel-storage.ts");
  assert.ok(storage.includes("export function makeSessionId"), "session storage helpers must live in chat-panel-storage");
  const shell = repoFile("src/features/workspace/ui/office/ChatPanel.tsx");
  assert.ok(shell.includes("export function ChatPanel"), "chat panel shell must live in ChatPanel");
  assert.ok(!shell.includes("async function send("), "chat panel shell must not define the send action");
});

test("slice 4aa: office view cards live in dedicated modules, OfficeView keeps the orchestrator", () => {
  const overview = repoFile("src/features/workspace/ui/office/Overview.tsx");
  assert.ok(overview.includes("export function Overview"), "overview panel must live in Overview");
  const card = repoFile("src/features/workspace/ui/office/AgentCard.tsx");
  assert.ok(card.includes("export function AgentCard"), "agent card must live in AgentCard");
  const shared = repoFile("src/features/workspace/ui/office/office-view-shared.ts");
  assert.ok(shared.includes("export const DAY_START"), "shared day constants must live in office-view-shared");
  const view = repoFile("src/features/workspace/ui/office/OfficeView.tsx");
  assert.ok(view.includes('from "./OfficeAside"'), "office view must source its aside (and thus the extracted cards) via OfficeAside");
  assert.ok(!view.includes("function Overview("), "office view must not redefine the overview panel");
  assert.ok(!view.includes("function RoomCard("), "office view must not redefine the room card");
});

test("slice 4ab: office view orchestrator decomposes into hooks and sections", () => {
  const hook = repoFile("src/features/workspace/ui/office/use-office-view.ts");
  assert.ok(hook.includes("export function useOfficeView"), "core office state must live in useOfficeView");
  const actions = repoFile("src/features/workspace/ui/office/use-office-actions.ts");
  assert.ok(actions.includes("export function useOfficeActions"), "office actions must live in useOfficeActions");
  const planning = repoFile("src/features/workspace/ui/office/office-walk-planning.ts");
  assert.ok(planning.includes("export function planAutonomousWalks"), "walk planning must live in office-walk-planning");
  const clock = repoFile("src/features/workspace/ui/office/OfficeClock.tsx");
  assert.ok(clock.includes("export function OfficeClock"), "clock section must live in OfficeClock");
  const aside = repoFile("src/features/workspace/ui/office/OfficeAside.tsx");
  assert.ok(aside.includes("export function OfficeAside"), "aside section must live in OfficeAside");
  const view = repoFile("src/features/workspace/ui/office/OfficeView.tsx");
  assert.ok(view.includes('from "./use-office-view"') || view.includes('from "./OfficeAside"'), "office view must compose hooks and sections");
  assert.ok(!view.includes("function useOfficeActions"), "office view must not define the actions hook");
});

test("slice 4ac: guide view sections live in dedicated modules behind a thin shell", () => {
  const shared = repoFile("src/features/workspace/ui/guide/guide-shared.tsx");
  assert.ok(shared.includes("export function Section"), "section frame must live in guide-shared");
  const live = repoFile("src/features/workspace/ui/guide/GuideLiveSection.tsx");
  assert.ok(live.includes("export function GuideLiveSection"), "live section must live in GuideLiveSection");
  const intro = repoFile("src/features/workspace/ui/guide/GuideIntroSections.tsx");
  assert.ok(intro.includes("export function GuideOverviewSection"), "overview section must live in GuideIntroSections");
  const view = repoFile("src/features/workspace/ui/guide/GuideView.tsx");
  assert.ok(view.includes('from "./GuideLiveSection"'), "guide view must compose the section modules");
  assert.ok(!view.includes("function Section("), "guide view must not redefine the section frame leaf");
  assert.ok(!view.includes('id="tools"'), "guide view must not inline the tools section");
});

test("slice 4ad: finance console decomposes into hook, cells and sections", () => {
  const hook = repoFile("src/features/finance/ui/use-finance-console.ts");
  assert.ok(hook.includes("export function useFinanceConsole"), "console state must live in useFinanceConsole");
  const cells = repoFile("src/features/finance/ui/finance-cells.tsx");
  assert.ok(cells.includes("export function ForecastRange"), "forecast cells must live in finance-cells");
  const forecast = repoFile("src/features/finance/ui/FinanceForecast.tsx");
  assert.ok(forecast.includes("export function FinanceForecast"), "forecast section must live in FinanceForecast");
  const view = repoFile("src/features/finance/ui/FinanceConsole.tsx");
  assert.ok(view.includes('from "./use-finance-console"'), "console must compose the hook");
  assert.ok(!view.includes("function ForecastRange("), "console must not redefine the forecast cells");
});

test("slice 4ae: mod workspace console decomposes into scene modules, hook and sections", () => {
  const hook = repoFile("src/features/employee/ui/use-mod-workspace.ts");
  assert.ok(hook.includes("export function useModWorkspace"), "workspace state must live in useModWorkspace");
  const scene = repoFile("src/features/employee/ui/mod-workspace-scene.ts");
  assert.ok(scene.includes("export function createScene"), "scene orchestration must live in mod-workspace-scene");
  const canvas = repoFile("src/features/employee/ui/mod-workspace-canvas.ts");
  assert.ok(canvas.includes("export function getWorkspacePalette"), "canvas helpers must live in mod-workspace-canvas");
  const view = repoFile("src/features/employee/ui/ModWorkspaceConsole.tsx");
  assert.ok(view.includes('from "./use-mod-workspace"'), "console must compose the hook");
  assert.ok(!view.includes("function createScene("), "console must not define the scene builder");
});

test("slice 4af: smart virtual office scene decomposes into room modules, hooks and sections", () => {
  const hook = repoFile("src/features/employee/ui/use-smart-office-scene.ts");
  assert.ok(hook.includes("export function useSmartOfficeScene"), "scene core state must live in useSmartOfficeScene");
  const room = repoFile("src/features/employee/ui/smart-office-room.ts");
  assert.ok(room.includes("export function createRoom"), "room builder must live in smart-office-room");
  const sanitize = repoFile("src/features/employee/ui/smart-office-sanitize.ts");
  assert.ok(sanitize.includes("export function sanitizeHtmlFragment"), "HTML sanitizer must live in smart-office-sanitize");
  const view = repoFile("src/features/employee/ui/SmartVirtualOfficeScene.tsx");
  assert.ok(view.includes('from "./use-smart-office-scene"'), "scene must compose the hooks");
  assert.ok(!view.includes("function createRoom("), "scene shell must not define the room builder");
});

test("slice 4ag: delegation cockpit decomposes into flow, stream and panel modules", () => {
  const hook = repoFile("src/features/delegation/ui/use-delegation-cockpit.ts");
  assert.ok(hook.includes("export function useDelegationCockpit"), "cockpit state must live in useDelegationCockpit");
  const flow = repoFile("src/features/delegation/ui/cockpit-flow.tsx");
  assert.ok(flow.includes("export function deriveNodeRuntime"), "runtime derivations must live in cockpit-flow");
  const stream = repoFile("src/features/delegation/ui/cockpit-stream.ts");
  assert.ok(stream.includes("export function buildStream"), "stream derivation must live in cockpit-stream");
  const view = repoFile("src/features/delegation/ui/DelegationCockpit.tsx");
  assert.ok(view.includes('from "./use-delegation-cockpit"'), "cockpit must compose the hook");
  assert.ok(!view.includes("function buildStream("), "cockpit must not define the stream builder");
});

test("slice 4ah: office layout editor decomposes into shared leaves, hooks and sections", () => {
  const hook = repoFile("src/features/agents/ui/use-office-layout-editor.ts");
  assert.ok(hook.includes("export function useOfficeLayoutEditor"), "editor core state must live in useOfficeLayoutEditor");
  const actions = repoFile("src/features/agents/ui/use-office-layout-editor-actions.ts");
  assert.ok(actions.includes("export function useOfficeLayoutEditorActions"), "editor actions must live in useOfficeLayoutEditorActions");
  const shared = repoFile("src/features/agents/ui/office-layout-editor-shared.tsx");
  assert.ok(shared.includes("export function WallNotes"), "wall notes must live in office-layout-editor-shared");
  const view = repoFile("src/features/agents/ui/OfficeLayoutEditor.tsx");
  assert.ok(view.includes('from "./use-office-layout-editor"'), "editor must compose the hooks");
  assert.ok(!view.includes("function WallNotes("), "editor shell must not define the wall notes leaf");
});

test("slice 4ai: AI calls console decomposes into helpers and section modules", () => {
  const helpers = repoFile("src/features/audit/ui/ai-calls-helpers.ts");
  assert.ok(helpers.includes("export function hrefFor"), "filter URL builder must live in ai-calls-helpers");
  const filterBar = repoFile("src/features/audit/ui/AiCallsFilterBar.tsx");
  assert.ok(filterBar.includes("export function FilterBar"), "filter bar must live in AiCallsFilterBar");
  const view = repoFile("src/features/audit/ui/AiCallsConsole.tsx");
  assert.ok(view.includes('from "./AiCallsFilterBar"'), "console must compose the section modules");
  assert.ok(!view.includes("function FilterBar("), "console shell must not define the filter bar");
});

test("slice 4aj: workflow view decomposes into helpers, hooks, and sections", () => {
  const helpers = repoFile("src/features/workflows/ui/workflow-view-helpers.ts");
  assert.ok(helpers.includes("export interface WorkflowFocus"), "focus scope contract must live in workflow-view-helpers");
  const view = repoFile("src/features/workflows/ui/WorkflowView.tsx");
  assert.ok(view.includes('from "./use-workflow-view"'), "workflow view must compose the hooks and sections");
  assert.ok(view.includes("export type { WorkflowFocus }"), "workflow view must re-export the focus contract for the page");
  assert.ok(!view.includes("function WorkflowEditor("), "shell must not define the editor");
});

test("slice 4ak: project lifecycle panel decomposes into helpers and sections", () => {
  const helpers = repoFile("src/features/projects/ui/project-lifecycle-helpers.ts");
  assert.ok(helpers.includes("export const PHASE_TONE"), "phase tones must live in project-lifecycle-helpers");
  const strip = repoFile("src/features/projects/ui/LifecycleStrip.tsx");
  assert.ok(strip.includes("export function LifecycleStrip"), "lifecycle strip must live in LifecycleStrip");
  const view = repoFile("src/features/projects/ui/ProjectLifecyclePanel.tsx");
  assert.ok(view.includes('export { LifecycleStrip } from "./LifecycleStrip"'), "panel must re-export the strip for dashboard cards");
  assert.ok(view.includes('from "./LifecyclePhaseRow"'), "panel must compose the section modules");
  assert.ok(!view.includes("function PhaseRow("), "panel shell must not define the phase row");
});

test("slice 4al: management dashboard decomposes into helpers, components, hook, and sections", () => {
  const helpers = repoFile("src/features/projects/ui/management/management-helpers.ts");
  assert.ok(helpers.includes("export const VISUALISATION_LABEL"), "visualisation labels must live in management-helpers");
  const hook = repoFile("src/features/projects/ui/management/use-management-dashboard.ts");
  assert.ok(hook.includes("export function useManagementDashboard"), "dashboard state must live in useManagementDashboard");
  const view = repoFile("src/features/projects/ui/management/ManagementDashboard.tsx");
  assert.ok(view.includes('from "./use-management-dashboard"'), "dashboard must compose the hook and sections");
  assert.ok(!view.includes("function RoleLens("), "dashboard shell must not define the role lens");
});

test("slice 4am: contexts console decomposes into helpers, hook, and sections", () => {
  const helpers = repoFile("src/features/knowledge/ui/contexts-helpers.ts");
  assert.ok(helpers.includes("export interface Draft"), "draft shape must live in contexts-helpers");
  const hook = repoFile("src/features/knowledge/ui/use-contexts-console.ts");
  assert.ok(hook.includes("export function useContextsConsole"), "console state must live in useContextsConsole");
  const view = repoFile("src/features/knowledge/ui/ContextsConsole.tsx");
  assert.ok(view.includes('from "./use-contexts-console"'), "console must compose the hook and sections");
  assert.ok(!view.includes("function MarkdownPreview("), "shell must not define the preview leaf");
});

test("slice 4an: meeting composer decomposes into helpers, pending card, hook, and sections", () => {
  const helpers = repoFile("src/features/meetings/ui/meeting-composer-helpers.ts");
  assert.ok(helpers.includes("export interface MeetingPlaceOption"), "place contract must live in meeting-composer-helpers");
  const pending = repoFile("src/features/meetings/ui/MeetingPendingCard.tsx");
  assert.ok(pending.includes("export function MeetingPendingCard"), "pending card must live in MeetingPendingCard");
  const view = repoFile("src/features/meetings/ui/MeetingComposer.tsx");
  assert.ok(view.includes('export { MeetingPendingCard } from "./MeetingPendingCard"'), "composer must re-export the pending card for the pending page");
  assert.ok(view.includes('from "./use-meeting-composer"'), "composer must compose the hook and sections");
  assert.ok(!view.includes("function MeetingPendingCard("), "shell must not define the pending card");
});

test("slice 4ao: HITL center decomposes into helpers, decision forms, hook, and view", () => {
  const helpers = repoFile("src/features/approvals/ui/hitl-center-helpers.ts");
  assert.ok(helpers.includes("export const POLL_MS"), "poll cadence must live in hitl-center-helpers");
  const meeting = repoFile("src/features/approvals/ui/HitlMeetingDecision.tsx");
  assert.ok(meeting.includes("export function MeetingDecision"), "meeting decision form must live in HitlMeetingDecision");
  const view = repoFile("src/features/approvals/ui/HitlCenter.tsx");
  assert.ok(view.includes('from "./use-hitl-center"'), "center must compose the hook and view");
  assert.ok(!view.includes("function MeetingDecision("), "shell must not define the decision forms");
});

test("slice 4ap: visual-guide diagrams split into typed per-set data files", () => {
  const types = repoFile("src/features/visual-guide/ui/guide-diagram-types.ts");
  assert.ok(types.includes("export interface GuideDiagram"), "diagram contract must live in guide-diagram-types");
  const data = repoFile("src/features/visual-guide/ui/guide-diagram-data-1.ts");
  assert.ok(data.includes("export const GUIDE_DIAGRAMS_1"), "diagram entries must live in per-set data files");
  const view = repoFile("src/features/visual-guide/ui/diagrams.ts");
  assert.ok(view.includes("...GUIDE_DIAGRAMS_1"), "diagrams module must compose the per-set data files");
  assert.ok(!view.includes('key: "data-flow"'), "diagrams module must not inline the entries");
});

test("slice 4aq: phase gate panel decomposes into helpers, hook, and sections", () => {
  const helpers = repoFile("src/features/delivery/ui/phase-gate-helpers.ts");
  assert.ok(helpers.includes("export function scopeForFinding"), "scope conversion must live in phase-gate-helpers");
  const hook = repoFile("src/features/delivery/ui/use-phase-gate-panel.ts");
  assert.ok(hook.includes("export function usePhaseGatePanel"), "gate state must live in usePhaseGatePanel");
  const view = repoFile("src/features/delivery/ui/PhaseGatePanel.tsx");
  assert.ok(view.includes('from "./use-phase-gate-panel"'), "gate panel must compose the hook and sections");
  assert.ok(!view.includes("function scopeForFinding("), "shell must not define the scope helper");
});

test("slice 4ar: skills console decomposes into helpers, form, hook, and sections", () => {
  const helpers = repoFile("src/features/knowledge/ui/skills-helpers.ts");
  assert.ok(helpers.includes("export interface Draft"), "draft shape must live in skills-helpers");
  const form = repoFile("src/features/knowledge/ui/SkillForm.tsx");
  assert.ok(form.includes("export function SkillForm"), "skill form must live in SkillForm");
  const view = repoFile("src/features/knowledge/ui/SkillsConsole.tsx");
  assert.ok(view.includes('from "./use-skills-console"'), "console must compose the hook and sections");
  assert.ok(!view.includes("function SkillForm("), "shell must not define the form");
});

test("slice 4as: dashboard view decomposes into KPI leaf, hook, and sections", () => {
  const kpi = repoFile("src/features/projects/ui/DashboardKpi.tsx");
  assert.ok(kpi.includes("export function Kpi"), "KPI tile must live in DashboardKpi");
  const hook = repoFile("src/features/projects/ui/use-dashboard-view.ts");
  assert.ok(hook.includes("export function useDashboardView"), "dashboard state must live in useDashboardView");
  const view = repoFile("src/features/projects/ui/DashboardView.tsx");
  assert.ok(view.includes('from "./use-dashboard-view"'), "dashboard must compose the hook and sections");
  assert.ok(!view.includes("function Kpi("), "shell must not define the KPI tile");
});

test("slice 4at: visual guide view decomposes into helpers, hook, and sections", () => {
  const helpers = repoFile("src/features/visual-guide/ui/visual-guide-helpers.ts");
  assert.ok(helpers.includes("export function unwrapMermaidSource"), "source helpers must live in visual-guide-helpers");
  const hook = repoFile("src/features/visual-guide/ui/use-visual-guide-view.ts");
  assert.ok(hook.includes("export function useVisualGuideView"), "guide state must live in useVisualGuideView");
  const view = repoFile("src/features/visual-guide/ui/VisualGuideView.tsx");
  assert.ok(view.includes('from "./use-visual-guide-view"'), "guide view must compose the hook and sections");
  assert.ok(!view.includes("function unwrapMermaidSource("), "shell must not define the source helpers");
});

test("slice 4au: Mermaid diagram decomposes into svg-fit helpers, hook, and view", () => {
  const fit = repoFile("src/features/visual-guide/ui/mermaid-svg-fit.ts");
  assert.ok(fit.includes("export function fitMermaidSvg"), "svg fitting must live in mermaid-svg-fit");
  const hook = repoFile("src/features/visual-guide/ui/use-mermaid-diagram.ts");
  assert.ok(hook.includes("export function useMermaidDiagram"), "diagram state must live in useMermaidDiagram");
  const view = repoFile("src/features/visual-guide/ui/MermaidDiagram.tsx");
  assert.ok(view.includes('from "./use-mermaid-diagram"'), "diagram must compose the hook and view");
  assert.ok(!view.includes("function fitMermaidSvg("), "shell must not define the fitting helpers");
});

test("slice 4av: chat tool gates console decomposes into helpers, hook, and sections", () => {
  const helpers = repoFile("src/features/chat/ui/chat-tool-gates-helpers.ts");
  assert.ok(helpers.includes("export function grantMap"), "grant conversions must live in chat-tool-gates-helpers");
  const hook = repoFile("src/features/chat/ui/use-chat-tool-gates.ts");
  assert.ok(hook.includes("export function useChatToolGates"), "gate state must live in useChatToolGates");
  const view = repoFile("src/features/chat/ui/ChatToolGatesConsole.tsx");
  assert.ok(view.includes('from "./use-chat-tool-gates"'), "console must compose the hook and sections");
  assert.ok(!view.includes("function grantMap("), "shell must not define the grant helpers");
});

test("slice 4aw: tools launcher decomposes into helpers, field leaf, hook, and view", () => {
  const helpers = repoFile("src/features/tooling/ui/tools-launcher-helpers.ts");
  assert.ok(helpers.includes("export const RISK_TONE"), "risk tones must live in tools-launcher-helpers");
  const field = repoFile("src/features/tooling/ui/ToolsLauncherField.tsx");
  assert.ok(field.includes("export function ToolField"), "argument field must live in ToolsLauncherField");
  const view = repoFile("src/features/tooling/ui/ToolsLauncher.tsx");
  assert.ok(view.includes('from "./use-tools-launcher"'), "launcher must compose the hook and view");
  assert.ok(!view.includes("function ToolField("), "shell must not define the argument field");
});

test("slice 4ax: bot GLB pool splits into load, cues, types, and pool modules", () => {
  const load = repoFile("src/features/workspace/ui/office/bot-glb-load.ts");
  assert.ok(load.includes("export function fetchGlbArrayBuffer"), "shared GLB fetching must live in bot-glb-load");
  const pool = repoFile("src/features/workspace/ui/office/bot-glb-pool.ts");
  assert.ok(pool.includes("export function createBotGlbPool"), "pool factory must live in bot-glb-pool");
  const view = repoFile("src/features/workspace/ui/office/bot-glb.ts");
  assert.ok(view.includes('export { createBotGlbPool } from "./bot-glb-pool"'), "bot-glb must re-export the pool factory");
  assert.ok(!view.includes("function fetchGlbArrayBuffer("), "bot-glb shell must not define the loader");
});

test("slice 4ay: create project form decomposes into helpers, hook, and sections", () => {
  const helpers = repoFile("src/features/projects/ui/create-project-form-helpers.ts");
  assert.ok(helpers.includes("export function initialForm"), "form seeding must live in create-project-form-helpers");
  const hook = repoFile("src/features/projects/ui/use-create-project-form.ts");
  assert.ok(hook.includes("export function useCreateProjectForm"), "form state must live in use-create-project-form");
  const view = repoFile("src/features/projects/ui/CreateProjectForm.tsx");
  assert.ok(view.includes('from "./CreateProjectBasics"'), "form shell must compose the sections");
  assert.ok(!view.includes("useState("), "shell must not hold form state");
});

test("slice 4az: project detail decomposes into helpers, hook, and sections", () => {
  const helpers = repoFile("src/features/projects/ui/project-detail-helpers.ts");
  assert.ok(helpers.includes("export const STATUS_ORDER"), "status order must live in project-detail-helpers");
  const hook = repoFile("src/features/projects/ui/use-project-detail-view.ts");
  assert.ok(hook.includes("export function useProjectDetailView"), "detail derivations must live in use-project-detail-view");
  const view = repoFile("src/features/projects/ui/ProjectDetailView.tsx");
  assert.ok(view.includes('from "./ProjectDetailOverview"'), "detail shell must compose the sections");
  assert.ok(!view.includes("STATUS_ORDER"), "shell must not define the status order");
});

test("slice 4ba: organization view decomposes into helpers, hook, leaves, and sections", () => {
  const helpers = repoFile("src/features/workspace/ui/organization/organization-helpers.ts");
  assert.ok(helpers.includes("export const RANK_TONE"), "rank tones must live in organization-helpers");
  const leaf = repoFile("src/features/workspace/ui/organization/OrgTreeNode.tsx");
  assert.ok(leaf.includes("export function TreeNode"), "tree node must live in OrgTreeNode");
  const hook = repoFile("src/features/workspace/ui/organization/use-organization-view.ts");
  assert.ok(hook.includes("export function useOrganizationView"), "hierarchy derivations must live in use-organization-view");
  const view = repoFile("src/features/workspace/ui/organization/OrganizationView.tsx");
  assert.ok(view.includes('from "./OrganizationHeader"'), "organization shell must compose the sections");
  assert.ok(!view.includes("function TreeNode("), "shell must not define the tree node");
});

test("slice 4bb: employee workstation decomposes into helpers, hook, and sections", () => {
  const helpers = repoFile("src/features/employee/ui/employee-workstation-helpers.ts");
  assert.ok(helpers.includes("export const VOICE_HUD_LABELS"), "voice HUD labels must live in employee-workstation-helpers");
  const hook = repoFile("src/features/employee/ui/use-employee-workstation-view.ts");
  assert.ok(hook.includes("export function useEmployeeWorkstationView"), "workstation state must live in use-employee-workstation-view");
  const view = repoFile("src/features/employee/ui/EmployeeWorkstationView.tsx");
  assert.ok(view.includes('from "./WorkstationScene"'), "workstation shell must compose the sections");
  assert.ok(!view.includes("VOICE_HUD_LABELS"), "shell must not define the voice HUD labels");
});

test("UI trees do not import infrastructure, platform, db or server-only modules", () => {
  // Match import statements only: guide/diagram copy legitimately mentions
  // infrastructure paths as documentation text.
  const importPattern = /^\s*import[\s\S]*?from\s+"([^"]+)"/gm;
  // Feature `server/actions` modules are the sanctioned client->server seam
  // (form actions); infrastructure/platform/db/server-only stay forbidden.
  const forbidden = [/^@\/db(\/|$)/, /^@\/platform\//, /\/infrastructure(\/|$)/, /^server-only$/, /^@\/features\/[^/]+\/server\/(?!.*actions)/];
  const uiFiles = [...sourceFiles("src/components"), ...sourceFiles("src/features").filter((f) => f.includes("/ui/"))];
  for (const file of uiFiles) {
    const source = repoFile(file);
    for (const match of source.matchAll(importPattern)) {
      const specifier = match[1];
      for (const pattern of forbidden) {
        assert.ok(!pattern.test(specifier), `${file} must not import ${specifier}`);
      }
    }
    assert.ok(!source.includes("components/staff-page-contracts"), `${file} still uses the old contract path`);
  }
});
