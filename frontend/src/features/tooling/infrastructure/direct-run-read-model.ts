import "server-only";
import { asc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/platform/db/client";
import {
  agentSkills,
  aiModels,
  assistantSettings,
  contextDocuments,
  projectMembers,
  projectPhases,
  projectSprints,
  projects,
  skills,
  tasks,
} from "@/platform/db/schema/index";
import { ensureContextSeed, ensureSkillDefinitions } from "@/features/knowledge/server/seed-actions";
import { ensureProjectLifecycle, ensureSprintHistory } from "@/features/projects/server/seed-actions";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import { agentRosterRepository } from "@/features/agents";
import { computeExpected, computeHealth, computeProgress, daysUntil } from "@/features/projects";
import { currentPhaseKey, isPhaseStatus, phaseProgress, SDLC_PHASES } from "@/shared/sdlc";
import { isRank } from "@/shared/rank";;
import { parseSharedContext, SHARED_CONTEXT_KEY } from "@/features/knowledge";
import { resolveSkillDefinition } from "@/features/knowledge";
import { normalizeManagementStyle } from "@/shared/management-style";;
import { normalizeHeaders } from "@/platform/ai/request-shaping";
import { keySlotIndexFor } from "@/platform/ai/provider-slots";
import { getRequestOptions } from "@/features/agents/server/request-actions";
import { clampPriorityLevel } from "@/shared/priority";
import { TASK_STATUSES, type ModelDTO, type Provider } from "@/shared/model";
import type { AgentRosterDTO } from "@/features/agents";
import type { ProjectDTO } from "@/features/projects";
import type { ContextDocumentDTO, SkillDTO } from "@/features/knowledge";

const PROVIDERS: Provider[] = ["openai", "anthropic", "google", "opencode", "opencode_payg"];

export type DirectRunProjectFacts = Pick<ProjectDTO,
  "id" | "code" | "name" | "summary" | "leadId" | "startDate" | "dueDate" | "daysLeft" |
  "priorityLevel" | "kind" | "managementStyle" | "archivedAt" | "memberIds" | "tasks" | "progress" |
  "expected" | "health" | "phases" | "currentPhase" | "sprints" | "standupMin"
>;

export interface DirectRunReadModel {
  agents: AgentRosterDTO[];
  skills: SkillDTO[];
  projects: DirectRunProjectFacts[];
  contexts: ContextDocumentDTO[];
  sharedNotes: string;
  model: ModelDTO | null;
  defaultUserAgent: string;
}

/** Reads only the records used to authorize and narrate a direct CEO tool run. */
export const directRunReadRepository = {
  async load(agentId: number): Promise<DirectRunReadModel> {
    await ensureSeed();
    await ensureProjectLifecycle();
    await ensureSkillDefinitions();
    await ensureContextSeed();
    await ensureSprintHistory();
    const [agents, projectRows] = await Promise.all([
      agentRosterRepository.listRoster() as Promise<AgentRosterDTO[]>,
      db.select().from(projects).where(isNull(projects.archivedAt)).orderBy(asc(projects.id)),
    ]);
    const [taskRows, memberRows, phaseRows, sprintRows, contextRows, sharedRows, requestOptions] = await Promise.all([
      db.select().from(tasks).orderBy(asc(tasks.id)),
      db.select().from(projectMembers),
      db.select().from(projectPhases).orderBy(asc(projectPhases.position)),
      db.select().from(projectSprints).orderBy(asc(projectSprints.projectId), asc(projectSprints.sprintNumber)),
      db.select().from(contextDocuments).orderBy(asc(contextDocuments.audience), asc(contextDocuments.title)),
      db.select({ value: assistantSettings.value }).from(assistantSettings).where(eq(assistantSettings.key, SHARED_CONTEXT_KEY)).limit(1),
      getRequestOptions(),
    ]);
    const agentOrder = new Map(agents.map((agent, index) => [agent.id, index]));
    const skillIds = [...new Set(agents.flatMap((agent) => agent.skillIds))];
    const [skillRows, skillLinks, modelRows] = await Promise.all([
      skillIds.length
        ? db.select({ id: skills.id, name: skills.name, category: skills.category, definition: skills.definition })
            .from(skills).where(inArray(skills.id, skillIds)).orderBy(asc(skills.category), asc(skills.name))
        : Promise.resolve([]),
      skillIds.length
        ? db.select({ agentId: agentSkills.agentId, skillId: agentSkills.skillId }).from(agentSkills)
            .where(inArray(agentSkills.agentId, agents.map((agent) => agent.id)))
        : Promise.resolve([]),
      agents.find((agent) => agent.id === agentId)?.modelId == null
        ? Promise.resolve([])
        : db.select().from(aiModels).where(eq(aiModels.id, agents.find((agent) => agent.id === agentId)!.modelId!)).limit(1),
    ]);
    const skillDTOs: SkillDTO[] = skillRows.map((row) => ({
      id: row.id,
      name: row.name,
      category: row.category,
      definition: resolveSkillDefinition(row.name, row.definition),
      agentCount: skillLinks.filter((link) => link.skillId === row.id).length,
      slug: null,
      license: null,
      compatibility: null,
      allowedTools: null,
      skillFilePath: null,
    }));
    const nameById = new Map(agents.map((agent) => [agent.id, agent.name]));
    const contexts: ContextDocumentDTO[] = contextRows.map((row) => ({
      id: row.id,
      title: row.title,
      body: row.body,
      audience: isRank(row.audience) ? row.audience : "staff",
      authorId: row.authorId,
      authorName: row.authorId === null ? "System" : nameById.get(row.authorId) ?? "System",
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
    const phasesByProject = new Map<number, typeof phaseRows>();
    for (const row of phaseRows) {
      const list = phasesByProject.get(row.projectId) ?? [];
      list.push(row);
      phasesByProject.set(row.projectId, list);
    }
    const sprintsByProject = new Map<number, typeof sprintRows>();
    for (const row of sprintRows) {
      const list = sprintsByProject.get(row.projectId) ?? [];
      list.push(row);
      sprintsByProject.set(row.projectId, list);
    }
    const projectFacts: DirectRunProjectFacts[] = projectRows.map((row) => {
      const projectTasks = taskRows.filter((task) => task.projectId === row.id).map((task) => ({
        id: task.id,
        projectId: task.projectId,
        assigneeId: task.assigneeId,
        title: task.title,
        status: TASK_STATUSES.includes(task.status as (typeof TASK_STATUSES)[number]) ? task.status as (typeof TASK_STATUSES)[number] : "todo",
        points: task.points,
        updatedAt: task.updatedAt.toISOString(),
      }));
      const memberIds = memberRows.filter((member) => member.projectId === row.id).map((member) => member.agentId).sort((a, b) => {
        if (a === row.leadId) return -1;
        if (b === row.leadId) return 1;
        return (agentOrder.get(a) ?? 0) - (agentOrder.get(b) ?? 0);
      });
      const progress = computeProgress(projectTasks);
      const expected = computeExpected(row.startDate, row.dueDate);
      const daysLeft = daysUntil(row.dueDate);
      const blocked = projectTasks.filter((task) => task.status === "blocked").length;
      const phaseRowsForProject = phasesByProject.get(row.id) ?? [];
      const statuses = SDLC_PHASES.map((meta) => {
        const phase = phaseRowsForProject.find((candidate) => candidate.phase === meta.key);
        return phase && isPhaseStatus(phase.status) ? phase.status : "pending";
      });
      const phases = SDLC_PHASES.map((meta, index) => {
        const phase = phaseRowsForProject.find((candidate) => candidate.phase === meta.key);
        return {
          phase: meta.key,
          position: meta.position,
          name: meta.name,
          status: statuses[index],
          ownerId: phase?.ownerId ?? row.leadId,
          startedAt: phase?.startedAt?.toISOString() ?? null,
          completedAt: phase?.completedAt?.toISOString() ?? null,
          updatedAt: phase?.updatedAt.toISOString() ?? "",
          reports: [],
        };
      });
      const projectSprints = (sprintsByProject.get(row.id) ?? []).map((sprint) => ({
        id: sprint.id,
        sprintNumber: sprint.sprintNumber,
        startDate: sprint.startDate,
        endDate: sprint.endDate,
        committedPoints: sprint.committedPoints,
        completedPoints: sprint.completedPoints,
        status: sprint.status === "closed" ? "closed" as const : "active" as const,
        snapshots: [],
      }));
      return {
        id: row.id,
        code: row.code,
        name: row.name,
        summary: row.summary,
        leadId: row.leadId,
        startDate: row.startDate,
        dueDate: row.dueDate,
        daysLeft,
        standupMin: row.standupMin,
        priorityLevel: clampPriorityLevel(row.priorityLevel),
        kind: row.kind === "bugfix" ? "bugfix" : "feature",
        managementStyle: normalizeManagementStyle(row.managementStyle),
        archivedAt: null,
        memberIds,
        tasks: projectTasks,
        progress,
        expected,
        health: computeHealth(progress, expected, blocked, daysLeft),
        phases,
        currentPhase: currentPhaseKey(statuses),
        sprints: projectSprints,
      };
    });
    const modelRow = modelRows[0];
    const provider: Provider = modelRow && PROVIDERS.includes(modelRow.provider as Provider) ? modelRow.provider as Provider : "openai";
    const model: ModelDTO | null = modelRow ? {
      id: modelRow.id,
      label: modelRow.label,
      provider,
      baseUrl: modelRow.baseUrl,
      apiType: modelRow.apiType === "responses" || modelRow.apiType === "chat_completions" ? modelRow.apiType : null,
      modelId: modelRow.modelId,
      note: modelRow.note,
      keySlotIndex: keySlotIndexFor(provider, modelRow.keySlot),
      headers: normalizeHeaders(modelRow.headers),
      userAgent: modelRow.userAgent,
    } : null;
    return {
      agents,
      skills: skillDTOs,
      projects: projectFacts,
      contexts,
      sharedNotes: parseSharedContext(sharedRows[0]?.value).notes,
      model,
      defaultUserAgent: requestOptions.defaultUserAgent,
    };
  },
};
