import "server-only";
import { asc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agentRosterRepository } from "@/features/agents";
import { ensureFinanceSeed, ensureForecastSeed } from "./seed";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import { ensureProjectLifecycle, ensureSprintHistory } from "@/features/projects/server/seed-actions";
import { projectMembers, projectSprints, projects, tasks } from "@/platform/db/schema/index";
import { computeExpected, computeHealth, computeProgress, daysUntil } from "@/features/projects";
import { TASK_STATUSES } from "@/shared/model";
import type { AgentRosterDTO } from "@/features/agents";
import { projectFinanceReadRows } from "../domain/read-projection";
import { readFinanceRows } from "./read-repository";

/** The project facts required by finance derivation, without unrelated workspace DTOs. */
export interface FinancePageProject {
  id: number;
  code: string;
  name: string;
  archivedAt: string | null;
  health: "on_track" | "at_risk" | "off_track" | "done";
  progress: number;
  tasks: { points: number; status: string }[];
  sprints: { status: string; committedPoints: number; completedPoints: number }[];
  leadId: number | null;
  memberIds: number[];
}

export interface FinancePageReadModel {
  agents: AgentRosterDTO[];
  projects: FinancePageProject[];
  budgets: ReturnType<typeof projectFinanceReadRows>["budgets"];
  financeEntries: ReturnType<typeof projectFinanceReadRows>["financeEntries"];
  revenueEntries: ReturnType<typeof projectFinanceReadRows>["revenueEntries"];
}

/** Reads only the active project delivery inputs, roster and money tables needed by the finance page. */
export const financePageReadRepository = {
  async load(): Promise<FinancePageReadModel> {
    await ensureSeed();
    await ensureProjectLifecycle();
    await ensureSprintHistory();
    await ensureFinanceSeed();
    await ensureForecastSeed();
    const [agents, projectRows, moneyRows] = await Promise.all([
      agentRosterRepository.listRoster() as Promise<AgentRosterDTO[]>,
      db.select().from(projects).where(isNull(projects.archivedAt)).orderBy(asc(projects.id)),
      readFinanceRows(),
    ]);
    const projectIds = projectRows.map((project) => project.id);
    const [taskRows, memberRows, sprintRows] = await Promise.all([
      projectIds.length
        ? db.select({ projectId: tasks.projectId, points: tasks.points, status: tasks.status })
            .from(tasks).where(inArray(tasks.projectId, projectIds)).orderBy(asc(tasks.id))
        : Promise.resolve([]),
      projectIds.length
        ? db.select({ projectId: projectMembers.projectId, agentId: projectMembers.agentId })
            .from(projectMembers).where(inArray(projectMembers.projectId, projectIds))
        : Promise.resolve([]),
      projectIds.length
        ? db.select({
            projectId: projectSprints.projectId,
            committedPoints: projectSprints.committedPoints,
            completedPoints: projectSprints.completedPoints,
            status: projectSprints.status,
          }).from(projectSprints).where(inArray(projectSprints.projectId, projectIds))
            .orderBy(asc(projectSprints.projectId), asc(projectSprints.sprintNumber))
        : Promise.resolve([]),
    ]);
    const names = new Map(agents.map((agent) => [agent.id, agent.name]));
    const agentOrder = new Map(agents.map((agent, index) => [agent.id, index]));
    const projectFacts: FinancePageProject[] = projectRows.map((project) => {
      const boardTasks = taskRows.filter((task) => task.projectId === project.id).map((task) => ({
        points: task.points,
        status: TASK_STATUSES.includes(task.status as (typeof TASK_STATUSES)[number]) ? task.status : "todo",
      }));
      const progress = computeProgress(boardTasks);
      const expected = computeExpected(project.startDate, project.dueDate);
      const daysLeft = daysUntil(project.dueDate);
      const blocked = boardTasks.filter((task) => task.status === "blocked").length;
      const memberIds = memberRows.filter((member) => member.projectId === project.id).map((member) => member.agentId)
        .sort((a, b) => {
          if (a === project.leadId) return -1;
          if (b === project.leadId) return 1;
          return (agentOrder.get(a) ?? 0) - (agentOrder.get(b) ?? 0);
        });
      return {
        id: project.id,
        code: project.code,
        name: project.name,
        archivedAt: null,
        health: computeHealth(progress, expected, blocked, daysLeft),
        progress,
        tasks: boardTasks,
        sprints: sprintRows.filter((sprint) => sprint.projectId === project.id).map((sprint) => ({
          status: sprint.status === "closed" ? "closed" : "active",
          committedPoints: sprint.committedPoints,
          completedPoints: sprint.completedPoints,
        })),
        leadId: project.leadId,
        memberIds,
      };
    });
    const nameOf = (id: number | null) => (id === null ? "" : names.get(id) ?? "Removed bot");
    const finance = projectFinanceReadRows({ ...moneyRows, nameOf });
    return { agents, projects: projectFacts, ...finance };
  },
};
