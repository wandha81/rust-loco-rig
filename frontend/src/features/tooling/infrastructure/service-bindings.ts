import "server-only";
import { writeProjectPhaseStatus, type ProjectPhaseWrite } from "@/features/projects/server/tool-actions";
import {
  archiveRimoraProject, assignRimoraProjectMember, deleteRimoraTask, removeRimoraProjectMember,
  requestRimoraProjectStatus, updateRimoraProject,
} from "@/features/projects/server/tool-actions";
import { prepareRimoraProjectCreate } from "@/features/projects/server/tool-actions";
import { recordRimoraProjectSprint } from "@/features/projects/server/tool-actions";
import {
  createDatabaseTask, getDatabaseProject, listDatabaseProjects, listDatabaseTasks, updateDatabaseTask,
} from "@/features/projects/server/tool-actions";
import type { PhaseStatus, SdlcPhaseKey } from "@/shared/sdlc";
import {
  createRimoraContext, deleteRimoraContext, listRimoraContexts, updateRimoraContext, updateRimoraSharedContext,
} from "@/features/knowledge/server/tool-actions";
import {
  activateRimoraSkill, createRimoraSkill, deleteRimoraSkill, listRimoraSkills, updateRimoraSkill,
} from "@/features/knowledge/server/tool-actions";
import {
  createRimoraAgent, listRimoraAgents, removeRimoraAgent, updateRimoraAgent,
} from "@/features/agents/server/tool-actions";
import { getRimoraConfig, updateRimoraConfig } from "@/features/workspace/server/tool-actions";
import {
  addRimoraFinanceEntry, readRimoraFinanceSummary, setRimoraFinanceBudget,
} from "@/features/finance/server/tool-actions";
import { conveneRimoraMeeting, listRimoraMeetings } from "@/features/meetings/server/tool-actions";
import {
  acknowledgeRimoraNotification, listRimoraNotifications,
} from "@/features/notifications/server/tool-actions";
import { listRimoraVisitors, manageRimoraVisitor } from "@/features/workspace/server/tool-actions";
import { listRimoraProjectReports, readRimoraProjectPhases } from "@/features/projects/server/tool-actions";
import { listRimoraWorkflows } from "@/features/delegation/server/tool-actions";
import type { ToolExecutionServices } from "@/ai/tools/contracts";

/**
 * Composition-bound product services for tool execution (WP3).
 *
 * Owning features implement the operations; this module binds them into the
 * `ToolExecutionServices` port the orchestrator installs per execution, so AI
 * adapters never import feature infrastructure. Tools whose services are
 * absent (contexts built outside the orchestrator) fail closed.
 */

/** Projects owns the project-write operations (WP3 slice 3d) and the database-tool family (WP3 slice 3e). */
const projectToolServices: ToolExecutionServices["projects"] = {
  prepareCreate: prepareRimoraProjectCreate,
  update: updateRimoraProject,
  archive: archiveRimoraProject,
  assignMember: assignRimoraProjectMember,
  removeMember: removeRimoraProjectMember,
  requestStatus: requestRimoraProjectStatus,
  deleteTask: deleteRimoraTask,
  recordSprint: recordRimoraProjectSprint,
  listProjects: listDatabaseProjects,
  getProject: getDatabaseProject,
  listTasks: listDatabaseTasks,
  createTask: createDatabaseTask,
  updateTask: updateDatabaseTask,
  readPhases: readRimoraProjectPhases,
  listReports: listRimoraProjectReports,
};

/** Projects owns the phase writer (WP3 slice 3a). */
const phaseWriteService: ToolExecutionServices["writePhase"] = (input) =>
  writeProjectPhaseStatus({
    projectId: input.projectId,
    phase: input.phase as SdlcPhaseKey,
    status: input.status as PhaseStatus,
    actorId: input.actorId,
    actorName: input.actorName,
    gate: input.gate as ProjectPhaseWrite["gate"],
  });

/** Knowledge owns the context operations (WP3 slice 3f). */
const contextToolServices: ToolExecutionServices["contexts"] = {
  list: listRimoraContexts,
  create: createRimoraContext,
  update: updateRimoraContext,
  delete: deleteRimoraContext,
  updateShared: updateRimoraSharedContext,
};

/** Knowledge owns the skill catalogue operations (WP3 slice 3g). */
const skillToolServices: ToolExecutionServices["skills"] = {
  list: listRimoraSkills,
  create: createRimoraSkill,
  update: updateRimoraSkill,
  delete: deleteRimoraSkill,
  activate: activateRimoraSkill,
};

/** Agents owns the roster operations (WP3 slice 3h). */
const agentToolServices: ToolExecutionServices["agents"] = {
  list: listRimoraAgents,
  create: createRimoraAgent,
  update: updateRimoraAgent,
  remove: removeRimoraAgent,
};

/** Workspace owns the configuration operations (WP3 slice 3i). */
const configToolServices: ToolExecutionServices["config"] = {
  get: getRimoraConfig,
  update: updateRimoraConfig,
};

/** Finance owns the ledger operations (WP3 slice 3j). */
const financeToolServices: ToolExecutionServices["finance"] = {
  readSummary: readRimoraFinanceSummary,
  setBudget: setRimoraFinanceBudget,
  addEntry: addRimoraFinanceEntry,
};

/** Meetings owns the meeting operations (WP3 slice 3k). */
const meetingToolServices: ToolExecutionServices["meetings"] = {
  list: listRimoraMeetings,
  convene: conveneRimoraMeeting,
};

/** Notifications owns the inbox operations (WP3 slice 3l). */
const notificationToolServices: ToolExecutionServices["notifications"] = {
  list: listRimoraNotifications,
  acknowledge: acknowledgeRimoraNotification,
};

/** Workspace owns the visitor operations (WP3 slice 3l). */
const visitorToolServices: ToolExecutionServices["visitors"] = {
  list: listRimoraVisitors,
  manage: manageRimoraVisitor,
};

/** Delegation owns the workflow catalogue read (WP3 slice 3m). */
const delegationToolServices: ToolExecutionServices["delegations"] = {
  listWorkflows: listRimoraWorkflows,
};

export const boundToolServices: ToolExecutionServices = {
  writePhase: phaseWriteService,
  projects: projectToolServices,
  contexts: contextToolServices,
  skills: skillToolServices,
  agents: agentToolServices,
  config: configToolServices,
  finance: financeToolServices,
  meetings: meetingToolServices,
  notifications: notificationToolServices,
  visitors: visitorToolServices,
  delegations: delegationToolServices,
};
