import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { ensureProjectLifecycle } from "./lifecycle-seed";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import { ensureSprintHistory } from "./sprint-seed";
import { projectActivity, projectMembers, projectPhases, projectReports, projectSprints, projectSprintSnapshots, projectStatusRequests, projects, scrumNotes, tasks, assistantSettings } from "@/platform/db/schema/index";
import { agentRosterRepository } from "@/features/agents";
import { clampPriorityLevel, normalizeProjectPolicy, priorityLabelForLevel } from "@/features/projects";
import { computeExpected, computeHealth, computeProgress, daysUntil } from "../domain/project";
import { currentPhaseKey, isPhaseStatus, isSdlcPhaseKey, phaseProgress, SDLC_PHASES } from "@/shared/sdlc";
import { normalizeManagementStyle } from "@/shared/management-style";;
import { TASK_STATUSES } from "@/shared/model";
import { type ProjectPolicyDTO } from "../domain/project-policy";
import type { AgentRosterDTO } from "@/features/agents";
import type { ProjectAction, ProjectDTO, ProjectPhaseDTO, ProjectStatusRequestDTO, ProjectActivityDTO, SprintDTO, ScrumNoteDTO, PhaseReportDTO, TaskDTO } from "../domain/project-dto";

const PROJECT_ACTIONS: ProjectAction[] = ["created", "archived", "restored", "phase_status", "member_added", "member_removed", "style", "report", "status_request", "status_request_resolved"];

function toScrumNote(row: typeof scrumNotes.$inferSelect): ScrumNoteDTO {
  return {
    id: row.id, projectId: row.projectId, heldAt: row.heldAt.toISOString(), summary: row.summary,
    entries: Array.isArray(row.entries) ? row.entries : [], source: row.source === "model" ? "model" : "local", sourceLabel: row.sourceLabel,
  };
}

function toPhaseReport(row: typeof projectReports.$inferSelect): PhaseReportDTO {
  return {
    id: row.id, projectId: row.projectId, phase: isSdlcPhaseKey(row.phase) ? row.phase : "planning",
    kind: row.kind === "report" ? "report" : "review", summary: row.summary, body: row.body,
    source: row.source === "model" ? "model" : "local", sourceLabel: row.sourceLabel, authorId: row.authorId,
    createdAt: row.createdAt.toISOString(),
  };
}

export interface ProjectPortfolioReadModel {
  agents: AgentRosterDTO[];
  projects: ProjectDTO[];
  projectPolicy: ProjectPolicyDTO;
}

/** Portfolio facts shared by staff project views; excludes finance, chat, meeting and office settings. */
export const projectPortfolioReadRepository = {
  async load(): Promise<ProjectPortfolioReadModel> {
    await ensureSeed();
    await ensureProjectLifecycle();
    await ensureSprintHistory();
    const [agents, projectRows, taskRows, memberRows, noteRows, phaseRows, reportRows, requestRows, activityRows, sprintRows, snapshotRows, policyRows] = await Promise.all([
      agentRosterRepository.listRoster() as Promise<AgentRosterDTO[]>,
      db.select().from(projects).orderBy(asc(projects.id)),
      db.select().from(tasks).orderBy(asc(tasks.id)),
      db.select().from(projectMembers),
      db.select().from(scrumNotes).orderBy(desc(scrumNotes.heldAt)).limit(80),
      db.select().from(projectPhases).orderBy(asc(projectPhases.position)),
      db.select().from(projectReports).orderBy(desc(projectReports.createdAt)).limit(600),
      db.select().from(projectStatusRequests).orderBy(desc(projectStatusRequests.createdAt)).limit(200),
      db.select().from(projectActivity).orderBy(desc(projectActivity.createdAt)).limit(400),
      db.select().from(projectSprints).orderBy(asc(projectSprints.projectId), asc(projectSprints.sprintNumber)),
      db.select().from(projectSprintSnapshots).orderBy(asc(projectSprintSnapshots.capturedAt)),
      db.select({ value: assistantSettings.value }).from(assistantSettings).where(eq(assistantSettings.key, "project_policy")).limit(1),
    ]);
    const agentOrder = new Map(agents.map((agent, index) => [agent.id, index]));
    const nameOf = (id: number | null) => id === null ? "" : agents.find((agent) => agent.id === id)?.name ?? "Removed bot";
    const mappedProjects: ProjectDTO[] = projectRows.map((project) => {
      const projectTasks: TaskDTO[] = taskRows.filter((task) => task.projectId === project.id).map((task) => ({
        id: task.id, projectId: task.projectId, assigneeId: task.assigneeId, title: task.title,
        status: TASK_STATUSES.includes(task.status as TaskDTO["status"]) ? task.status as TaskDTO["status"] : "todo",
        points: task.points, updatedAt: task.updatedAt.toISOString(),
      }));
      const memberIds = memberRows.filter((member) => member.projectId === project.id).map((member) => member.agentId).sort((a, b) => {
        if (a === project.leadId) return -1;
        if (b === project.leadId) return 1;
        return (agentOrder.get(a) ?? 0) - (agentOrder.get(b) ?? 0);
      });
      const progress = computeProgress(projectTasks);
      const expected = computeExpected(project.startDate, project.dueDate);
      const daysLeft = daysUntil(project.dueDate);
      const blocked = projectTasks.filter((task) => task.status === "blocked").length;
      const phaseReportRows = reportRows.filter((row) => row.projectId === project.id);
      const phases: ProjectPhaseDTO[] = SDLC_PHASES.map((meta) => {
        const row = phaseRows.find((candidate) => candidate.projectId === project.id && candidate.phase === meta.key);
        return {
          phase: meta.key, position: meta.position, name: meta.name,
          status: row && isPhaseStatus(row.status) ? row.status : "pending",
          ownerId: row?.ownerId ?? project.leadId,
          startedAt: row?.startedAt?.toISOString() ?? null, completedAt: row?.completedAt?.toISOString() ?? null,
          updatedAt: row?.updatedAt.toISOString() ?? "",
          reports: phaseReportRows.filter((report) => report.phase === meta.key).map(toPhaseReport).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        };
      });
      const phaseStatuses = phases.map((phase) => phase.status);
      const statusRequests: ProjectStatusRequestDTO[] = requestRows.filter((row) => row.projectId === project.id).map((row) => ({
        id: row.id, projectId: row.projectId, note: row.note,
        status: row.status === "done" ? "done" : row.status === "cancelled" ? "cancelled" : "open",
        requestedById: row.requestedById, requestedByName: nameOf(row.requestedById) || "Removed bot",
        targetId: row.targetId, targetName: nameOf(row.targetId) || "Unassigned",
        createdAt: row.createdAt.toISOString(), resolvedAt: row.resolvedAt?.toISOString() ?? null,
        resolvedByName: nameOf(row.resolvedById),
      }));
      const activity: ProjectActivityDTO[] = activityRows.filter((row) => row.projectId === project.id).slice(0, 20).map((row) => ({
        id: row.id, projectId: row.projectId, action: PROJECT_ACTIONS.includes(row.action as ProjectAction) ? row.action as ProjectAction : "created",
        detail: row.detail, actorId: row.actorId, actorName: nameOf(row.actorId) || "System", createdAt: row.createdAt.toISOString(),
      }));
      const sprints: SprintDTO[] = sprintRows.filter((row) => row.projectId === project.id).map((row) => ({
        id: row.id, sprintNumber: row.sprintNumber, startDate: row.startDate, endDate: row.endDate,
        committedPoints: row.committedPoints, completedPoints: row.completedPoints,
        status: row.status === "closed" ? "closed" : "active",
        snapshots: snapshotRows.filter((snapshot) => snapshot.sprintId === row.id).map((snapshot) => ({
          id: snapshot.id, capturedAt: snapshot.capturedAt.toISOString(), remainingPoints: snapshot.remainingPoints,
          donePoints: snapshot.donePoints, source: snapshot.source === "manual" ? "manual" : "standup",
        })),
      }));
      const priorityLevel = clampPriorityLevel(project.priorityLevel);
      const lastNote = noteRows.find((note) => note.projectId === project.id);
      return {
        id: project.id, code: project.code, name: project.name, summary: project.summary, leadId: project.leadId,
        startDate: project.startDate, dueDate: project.dueDate, daysLeft, standupMin: project.standupMin,
        priority: priorityLabelForLevel(priorityLevel), priorityLevel,
        kind: project.kind === "bugfix" ? "bugfix" : "feature",
        managementStyle: normalizeManagementStyle(project.managementStyle), delegationWorkflowId: project.delegationWorkflowId ?? null,
        deliveryMode: project.deliveryMode ?? "NEW",
        archivedAt: project.archivedAt?.toISOString() ?? null, memberIds, tasks: projectTasks, progress, expected,
        health: computeHealth(progress, expected, blocked, daysLeft), lastScrum: lastNote ? toScrumNote(lastNote) : null,
        phases, phaseProgress: phaseProgress(phaseStatuses), currentPhase: currentPhaseKey(phaseStatuses), statusRequests, activity, sprints,
      };
    });
    return { agents, projects: mappedProjects, projectPolicy: normalizeProjectPolicy(policyRows[0]?.value ?? "") };
  },
};
