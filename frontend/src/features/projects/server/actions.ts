"use server";

import { staffAccess } from "@/features/identity";
import { resolveCeo } from "@/platform/auth/ceo";
import { scrumReadRepository } from "../infrastructure/scrum-read-model";
import { notifyBlockedTask, notifyGateClosed, notifySprintClosed } from "@/features/notifications";
import { queueProjectDelegation } from "@/features/delegation/server/engine-actions";
import { SDLC_PHASES, nextPhaseKey, phaseMeta } from "@/shared/sdlc";
import type { SdlcPhaseKey } from "@/shared/sdlc";
import { phaseGatesEnabled } from "@/features/delivery/server/gate-actions";
import type { Workspace } from "@/features/workspace";
import type { TaskStatus } from "@/shared/model";
import { MANAGEMENT_STYLE_LABEL } from "@/shared/management-style";
import { MANAGEMENT_STYLE_META } from "@/features/projects";;
import type { ManagementStyleKey } from "@/shared/management-style";
import { actingContext } from "./acting-context";
import { creationHandler } from "./creation";
import { creationRepository } from "../infrastructure/creation";
import { membershipRepository } from "../infrastructure/membership";
import { membershipHandlers } from "./membership";
import { phaseStatusHandler } from "./phase-status";
import { phaseStatusRepository } from "../infrastructure/phase-status";
import { taskStatusRepository } from "../infrastructure/task-status";
import { taskStatusHandler } from "./task-status";
import { manualSprintRepository } from "../infrastructure/sprint-record";
import { manualSprintRecordHandler } from "./sprint-record";
import { statusRequestRepository } from "../infrastructure/status-request";
import { statusRequestHandler } from "./status-request";
import { statusRequestResolutionHandler } from "./status-request-resolution";
import { notifyStatusRequest } from "@/features/notifications";
import type { CreateProjectInput } from "../domain/creation";
import type { PhaseReportDTO, ProjectStatusRequestDTO } from "../domain/project-dto";
import { logProjectActivity } from "./activity";
import { portfolioRepository } from "../infrastructure/portfolio";
import { portfolioHandlers } from "./portfolio";
import type { ActionResult } from "@/shared/result";
import type { ActingRole } from "../domain/project-policy";
import { boardView, staffingPolicyRepository } from "../infrastructure/preferences";
import { preferencesHandlers } from "./preferences";
import { phaseReportsHandler } from "./phase-reports";
import { requireStaffAccess } from "@/features/identity";
import { publishArtifactForStaff } from "@/features/delivery/server/harness-actions";
import { pullVerificationEvidenceForStaff } from "./verification-pull";
import {
  getPhaseGateDossierAction as getGateDossier,
  recordPhaseGateDecisionAction as recordGateDecision,
  revokePhaseGateDecisionAction as revokeGateDecisionAction,
} from "./phase-gate-actions";
import {
  acceptPhaseRiskAction as acceptPhaseRisk,
  recordPhaseAdvisoryGradeAction as recordAdvisoryGrade,
  revokePhaseRiskAcceptanceAction as revokePhaseRisk,
} from "./phase-risk-actions";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.projects.server.actions");
const portfolio = portfolioHandlers(staffAccess, {
  context: actingContext, repo: portfolioRepository, activity: logProjectActivity, now: () => new Date(),
  stageCount: style => MANAGEMENT_STYLE_META[style].stages.length, styleLabel: style => MANAGEMENT_STYLE_LABEL[style],
});
const preferences = preferencesHandlers(staffAccess, boardView, staffingPolicyRepository);
const phaseReports = phaseReportsHandler(staffAccess);
const membership = membershipHandlers(staffAccess, {
  context: actingContext, repo: membershipRepository, activity: logProjectActivity,
});
const phaseStatus = phaseStatusHandler(staffAccess, {
  context: actingContext,
  gatesEnabled: phaseGatesEnabled,
  phaseName: phase => phaseMeta(phase as SdlcPhaseKey).name,
  nextPhaseName: phase => {
    const next = nextPhaseKey(phase as SdlcPhaseKey);
    return next ? phaseMeta(next).name : null;
  },
  write: phaseStatusRepository.write,
  notify: ({ workspace, ...input }) => notifyGateClosed(workspace as Pick<Workspace, "agents">, input),
});
const taskStatus = taskStatusHandler(staffAccess, {
  repo: taskStatusRepository,
  now: () => new Date(),
  async blockedContext(projectId) {
    const readModel = await scrumReadRepository.load(projectId, { includeArchived: true });
    if (!readModel) return null;
    const project = readModel.project;
    const actor = resolveCeo(readModel.agents);
    return {
      workspace: { agents: readModel.agents },
      project: { id: project.id, code: project.code, name: project.name, leadId: project.leadId, memberIds: project.memberIds },
      actorName: actor?.name ?? "The board",
    };
  },
  notifyBlocked: ({ workspace, ...input }) => notifyBlockedTask(workspace as Pick<Workspace, "agents">, input),
});
const manualSprint = manualSprintRecordHandler(staffAccess, {
  async workspace(projectId) {
    const readModel = await scrumReadRepository.load(projectId, { includeArchived: true });
    if (!readModel) return { agents: [], projects: [] };
    const project = readModel.project;
    return {
      agents: readModel.agents,
      projects: [{
        id: project.id,
        startDate: project.startDate,
        code: project.code,
        name: project.name,
        leadId: project.leadId,
        memberIds: project.memberIds,
        tasks: project.tasks,
      }],
    };
  },
  repo: manualSprintRepository,
  notifyClosed: ({ workspace, project, closed }) => notifySprintClosed(workspace as Pick<Workspace, "agents">, {
    project,
    sprintId: closed.id,
    sprintNumber: closed.sprintNumber,
    committedPoints: closed.committedPoints,
    completedPoints: closed.completedPoints,
  }),
});
const statusRequest = statusRequestHandler(staffAccess, {
  context: actingContext,
  repo: statusRequestRepository,
  activity: logProjectActivity,
  notify: ({ workspace, requestId, ...input }) => notifyStatusRequest(workspace as Pick<Workspace, "agents">, { requestId, ...input }),
});
const resolveStatusRequest = statusRequestResolutionHandler(staffAccess, {
  context: actingContext,
  repo: statusRequestRepository,
  activity: logProjectActivity,
  now: () => new Date(),
});
const openProject = creationHandler(staffAccess, {
  context: actingContext,
  repo: creationRepository,
  phases: SDLC_PHASES,
  now: () => new Date(),
  queue: queueProjectDelegation,
  queueFailed: (reason) => log.error("queueprojectdelegation_failed", { error: reason }),
});

export async function setProjectRole(role: string): Promise<ActionResult<ActingRole>> {
  return preferences.setProjectRole(role);
}

export async function saveProjectPolicy(input: { maxProjectsPerStaff: number }): Promise<ActionResult> {
  return preferences.saveProjectPolicy(input);
}

export async function archiveProject(id: number, restore = false): Promise<ActionResult> {
  return portfolio.archive({ id, restore });
}

export async function setProjectManagementStyle(
  projectId: number, style: string,
): Promise<ActionResult<{ managementStyle: ManagementStyleKey }>> {
  return portfolio.style({ projectId, style });
}

export async function createProject(input: CreateProjectInput): Promise<ActionResult<{ id: number }>> {
  return openProject(input);
}

export async function assignProjectMember(projectId: number, agentId: number): Promise<ActionResult<{ load: number }>> {
  return membership.assign({ projectId, agentId });
}

export async function removeProjectMember(projectId: number, agentId: number): Promise<ActionResult> {
  return membership.remove({ projectId, agentId });
}

export async function setProjectPhaseStatus(projectId: number, phase: string, status: string): Promise<ActionResult> {
  return phaseStatus({ projectId, phase, status });
}

export async function updateTaskStatus(id: number, status: TaskStatus): Promise<ActionResult> {
  return taskStatus({ id, status });
}

export async function recordSprint(projectId: number): Promise<ActionResult<import("../infrastructure/sprint-record").RecordedSprint>> {
  return manualSprint({ projectId });
}

export async function requestProjectStatusUpdate(input: {
  projectId: number;
  targetId: number;
  note: string;
}): Promise<ActionResult<ProjectStatusRequestDTO>> {
  return statusRequest(input);
}

export async function resolveProjectStatusRequest(id: number, outcome: "done" | "cancelled" = "done"): Promise<ActionResult> {
  return resolveStatusRequest({ id, outcome });
}

export async function generateProjectPhaseReports(projectId: number, phase: string): Promise<ActionResult<{ review: PhaseReportDTO; report: PhaseReportDTO }>> {
  return phaseReports({ projectId, phase });
}

export async function pullVerificationEvidence(input: { projectId: number; linkId: number }) {
  return pullVerificationEvidenceForStaff(input);
}

export async function recordPhaseGateDecisionAction(input: Parameters<typeof recordGateDecision>[0]) {
  return recordGateDecision(input);
}

export async function revokePhaseGateDecisionAction(input: Parameters<typeof revokeGateDecisionAction>[0]) {
  return revokeGateDecisionAction(input);
}

export async function getPhaseGateDossierAction(projectId: number, phase: SdlcPhaseKey) {
  return getGateDossier(projectId, phase);
}

export type PhaseAdvisoryActionResult = import("./phase-risk-actions").PhaseAdvisoryActionResult;

export async function acceptPhaseRiskAction(input: Parameters<typeof acceptPhaseRisk>[0]) {
  return acceptPhaseRisk(input);
}

export async function revokePhaseRiskAcceptanceAction(input: Parameters<typeof revokePhaseRisk>[0]) {
  return revokePhaseRisk(input);
}

export async function recordPhaseAdvisoryGradeAction(input: Parameters<typeof recordAdvisoryGrade>[0]) {
  return recordAdvisoryGrade(input);
}

export async function publishSdlcArtifact(projectId: number, artifactId: number, expectedHash: string) {
  const access = await requireStaffAccess();
  if (access.mode !== "session") return { ok: false as const, message: "An authenticated staff session is required." };
  return publishArtifactForStaff(access.session.agent.id, projectId, artifactId, expectedHash);
}
