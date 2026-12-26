import "server-only";
import { defineTool } from "@/ai/tools/define-tool";
import { rimoraProjectCreateInput, projectRimoraProjectCreateWire, type RimoraProjectCreateInput } from "@/ai/tools/adapters/rimora/project-create-input";
import { rimoraProjectUpdateInput, rimoraProjectArchiveInput, rimoraProjectMemberInput, projectRimoraProjectUpdateWire, projectRimoraProjectArchiveWire, projectRimoraProjectMemberWire, type RimoraProjectUpdateInput, type RimoraProjectArchiveInput, type RimoraProjectMemberInput } from "@/ai/tools/adapters/rimora/project-mutation-input";
import { rimoraProjectIdInput, rimoraIdInput, rimoraStatusRequestInput, rimoraReportsListInput, projectRimoraIdWire, projectRimoraStatusWire, projectRimoraReportsWire, type StatusRequestInput } from "@/ai/tools/adapters/rimora/delivery-input";
import { requireRimoraRanks as requireRanks, actingRoleForRank, isRimoraManagementRank, requireProjectParticipantOrManagement } from "@/features/tooling";
import { canManageProject, type RimoraProjectCreateResult } from "@/features/projects";
import { Rank } from "@/shared/rank";;
import { eraseRegisteredTool, type RegisteredTool, type RegisteredToolEntry, type ToolExecutionContext } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { withAuthorization } from "./authorization";

const MANAGEMENT_RANKS: Pick<ReadonlySet<Rank>, "has"> = { has: isRimoraManagementRank };

/**
 * Projects owns the project operations (writes from WP3 slice 3d, the
 * database family from 3e, and the phase/report reads from 3m), bound by
 * the orchestrator into the execution context — this adapter must not
 * import feature infrastructure. Fail closed when unbound.
 */
function projectServices(context: ToolExecutionContext) {
  const services = context.services?.projects;
  if (!services) {
    throw new ToolExecutionError("internal", "Project operations are unavailable in this execution context.");
  }
  return services;
}

/* ==========================================================================
 * A. Projects & Delivery (SDLC)
 * ========================================================================== */

/**
 * Chat asks to create a project -> offer a pre-filled form link, never insert a row.
 *
 * The tool normalises the fields the AI gathered in conversation and returns a
 * `/project/new` link pre-populated with them; the user reviews, edits and submits the form
 * (or cancels), and only the form's `createProject` action writes the project. Which fields
 * are mandatory before the link may be offered is deployment-configured through
 * `RIMORA_PROJECT_CREATE_REQUIRED` (comma-separated names of: code, name, summary,
 * priorityLevel, kind, startDate, dueDate, standupMin, lead, leadId, managementStyle,
 * delegationWorkflowId). `lead` and `leadId` are interchangeable for the team lead
 * assignment requirement.
 */
const rimoraProjectsCreate: RegisteredTool<RimoraProjectCreateInput, RimoraProjectCreateResult> = defineTool({
  name: "rimora.projects.create",
  version: 1,
  description:
    "Prepare a project creation hand-off instead of creating a project directly. When a user asks to create/open/start a project, " +
    "collect the mandatory fields (deployment-configured via RIMORA_PROJECT_CREATE_REQUIRED; by default: project code, name, summary, " +
    "priority level 1-5, kind (feature/epic/story or bugfix/bug/hotfix), start date, proposed due date, delivery type (prince2, waterfall, " +
    "agile/scrum, hybrid or kanban/lean) and team lead assignment (lead display name or leadId)), call this tool, and present the returned " +
    "url as a clickable link. It opens the create-project form pre-filled with these parameters, where the user can edit anything, submit to " +
    "create the project, or cancel. Nothing is created until the form is submitted; missing mandatory fields are refused so the conversation " +
    "can gather them first.",
  capability: "rimora",
  risk: "read",
  approval: "never",
  timeoutMs: 8_000,
  maxResultBytes: 20_000,
  input: rimoraProjectCreateInput,
  projectWireSchema: projectRimoraProjectCreateWire,
  async execute(args, context) {
    return await projectServices(context).prepareCreate(args, context.principal);
  },
});

const rimoraProjectsUpdate: RegisteredTool<RimoraProjectUpdateInput, { id: number; code: string; name: string; managementStyle: string }> = defineTool({
  name: "rimora.projects.update",
  version: 1,
  description: "Update an active RIMORA project's details or delivery style after operator approval.",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 8_000,
  maxResultBytes: 50_000,
  input: rimoraProjectUpdateInput,
  projectWireSchema: projectRimoraProjectUpdateWire,
  async execute(args, context) {
    return await projectServices(context).update(args, context.principal);
  },
});

const rimoraProjectsArchive: RegisteredTool<RimoraProjectArchiveInput, { id: number; archived: boolean }> = defineTool({
  name: "rimora.projects.archive",
  version: 1,
  description: "Archive (remove from active board) or restore a RIMORA project while preserving full history.",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 8_000,
  maxResultBytes: 50_000,
  input: rimoraProjectArchiveInput,
  projectWireSchema: projectRimoraProjectArchiveWire,
  async execute(args, context) {
    return await projectServices(context).archive(args, context.principal);
  },
});

const rimoraProjectsAssignMember: RegisteredTool<RimoraProjectMemberInput, { projectId: number; agentId: number; load: number }> = defineTool({
  name: "rimora.projects.assign_member",
  version: 1,
  description: "Assign an active bot to a RIMORA project, respecting the workspace staffing limit.",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 8_000,
  maxResultBytes: 50_000,
  input: rimoraProjectMemberInput,
  projectWireSchema: projectRimoraProjectMemberWire,
  async execute(args, context) {
    return await projectServices(context).assignMember(args, context.principal);
  },
});

const rimoraProjectsRemoveMember: RegisteredTool<RimoraProjectMemberInput, { projectId: number; agentId: number; removed: boolean }> = defineTool({
  name: "rimora.projects.remove_member",
  version: 1,
  description: "Remove a team member from an active RIMORA project (cannot remove the current project lead).",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 8_000,
  maxResultBytes: 50_000,
  input: rimoraProjectMemberInput,
  projectWireSchema: projectRimoraProjectMemberWire,
  async execute(args, context) {
    return await projectServices(context).removeMember(args, context.principal);
  },
});

const rimoraProjectsPhases: RegisteredTool<{ projectId: number }, {
  projectId: number;
  leadId: number | null;
  memberIds: number[];
  phases: Array<{
    phase: string;
    position: number;
    status: string;
    ownerId: number | null;
    startedAt: string | null;
    completedAt: string | null;
  }>;
}> = defineTool({
  name: "rimora.projects.phases",
  version: 1,
  description: "Read the seven SDLC phases and staffing roster for one RIMORA project.",
  capability: "rimora",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: rimoraProjectIdInput,
  projectWireSchema: projectRimoraIdWire,
  async execute(args, context) {
    return await projectServices(context).readPhases(args);
  },
});

const rimoraProjectsStatusRequest: RegisteredTool<StatusRequestInput, { id: number; projectId: number; status: string }> = defineTool({
  name: "rimora.projects.status_request",
  version: 1,
  description: "Create a CTO status-refresh request or resolve an open status request as IT Management.",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 8_000,
  maxResultBytes: 50_000,
  input: rimoraStatusRequestInput,
  projectWireSchema: projectRimoraStatusWire,
  async execute(args, context) {
    return await projectServices(context).requestStatus(args, context.principal);
  },
});

const rimoraProjectsRecordSprint: RegisteredTool<{ projectId: number }, {
  projectId: number;
  sprintNumber: number;
  committedPoints: number;
  donePoints: number;
  remainingPoints: number;
}> = defineTool({
  name: "rimora.projects.record_sprint",
  version: 1,
  description: "Record the current sprint and today's burndown snapshot for an active project.",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 8_000,
  maxResultBytes: 50_000,
  input: rimoraProjectIdInput,
  projectWireSchema: projectRimoraIdWire,
  async execute(args, context) {
    return await projectServices(context).recordSprint(args, context.principal);
  },
});

const rimoraTasksDelete: RegisteredTool<{ id: number }, { id: number; projectId: number; deleted: true }> = defineTool({
  name: "rimora.tasks.delete",
  version: 1,
  description: "Delete one task from an active RIMORA project after explicit operator approval.",
  capability: "rimora",
  risk: "destructive",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: rimoraIdInput,
  projectWireSchema: projectRimoraIdWire,
  async execute(args, context) {
    return await projectServices(context).deleteTask(args, context.principal);
  },
});

const rimoraReportsList: RegisteredTool<{ projectId: number; limit: number; offset: number }, Array<{
  id: number;
  projectId: number;
  phase: string;
  kind: string;
  summary: string;
  source: string;
  sourceLabel: string;
  createdAt: string;
}>> = defineTool({
  name: "rimora.reports.list",
  version: 1,
  description: "List bounded SDLC phase reviews and reports for one RIMORA project.",
  capability: "rimora",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: rimoraReportsListInput,
  projectWireSchema: projectRimoraReportsWire,
  async execute(args, context) {
    return await projectServices(context).listReports(args);
  },
});

export const RIMORA_DELIVERY_TOOLS: readonly RegisteredToolEntry[] = [
  eraseRegisteredTool(withAuthorization(rimoraProjectsCreate, {
    precheck: (agent) => {
      if (!actingRoleForRank(agent.rank)) throw new ToolExecutionError("denied", "Only CTO, CEO, or IT Management may create a project.");
    },
    check: async (args, agent) => {
      const role = actingRoleForRank(agent.rank);
      if (!role) throw new ToolExecutionError("denied", "Only CTO, CEO, or IT Management may create a project.");
      const rule = canManageProject(role, { priorityLevel: args.priorityLevel, kind: args.kind });
      if (!rule.ok) throw new ToolExecutionError("denied", rule.error ?? "Your rank cannot create this project.");
    },
  })),
  eraseRegisteredTool(withAuthorization(rimoraProjectsUpdate, {
    precheck: (agent) => {
      if (!actingRoleForRank(agent.rank)) throw new ToolExecutionError("denied", "Only CTO, CEO, or IT Management may update a project.");
    },
  })),
  eraseRegisteredTool(withAuthorization(rimoraProjectsArchive, {
    precheck: (agent) => {
      if (!actingRoleForRank(agent.rank)) throw new ToolExecutionError("denied", "Only CTO, CEO, or IT Management may archive or restore a project.");
    },
  })),
  eraseRegisteredTool(withAuthorization(rimoraProjectsAssignMember, {
    precheck: (agent) => requireRanks(agent, MANAGEMENT_RANKS, "Only IT Management or executive leadership may assign project members."),
  })),
  eraseRegisteredTool(withAuthorization(rimoraProjectsRemoveMember, {
    precheck: (agent) => requireRanks(agent, MANAGEMENT_RANKS, "Only IT Management or executive leadership may change project staff."),
  })),
  eraseRegisteredTool(withAuthorization(rimoraProjectsPhases)),
  eraseRegisteredTool(withAuthorization(rimoraProjectsStatusRequest, {
    precheck: (agent) => requireRanks(agent, MANAGEMENT_RANKS, "Only CTO, CEO, or IT Management may manage status requests."),
  })),
  eraseRegisteredTool(withAuthorization(rimoraProjectsRecordSprint, {
    check: async (args, agent) => requireProjectParticipantOrManagement(agent, args.projectId),
  })),
  eraseRegisteredTool(withAuthorization(rimoraTasksDelete, {
    precheck: (agent) => requireRanks(agent, MANAGEMENT_RANKS, "Only management or project leads may delete tasks."),
  })),
  eraseRegisteredTool(withAuthorization(rimoraReportsList)),
];
