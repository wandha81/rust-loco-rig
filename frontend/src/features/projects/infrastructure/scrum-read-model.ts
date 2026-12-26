import "server-only";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agentSkills, aiModels, assistantSettings, contextDocuments, projectMembers, projectPhases, projectSprints, projects, skills, tasks } from "@/platform/db/schema/index";
import { ensureContextSeed, ensureSkillDefinitions } from "@/features/knowledge/server/seed-actions";
import { ensureProjectLifecycle } from "./lifecycle-seed";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import { ensureSprintHistory } from "./sprint-seed";
import { agentRosterRepository } from "@/features/agents";
import { computeExpected, computeHealth, computeProgress, daysUntil } from "../domain/project";
import { isPhaseStatus, currentPhaseKey, phaseProgress, SDLC_PHASES } from "@/shared/sdlc";
import { isRank } from "@/shared/rank";;
import { parseSharedContext, SHARED_CONTEXT_KEY } from "@/features/knowledge";
import { resolveSkillDefinition } from "@/features/knowledge";
import { normalizeManagementStyle } from "@/shared/management-style";;
import { normalizeHeaders } from "@/platform/ai/request-shaping";
import { keySlotIndexFor } from "@/platform/ai/provider-slots";
import { getRequestOptions } from "@/features/agents/server/request-actions";
import { TASK_STATUSES, type ModelDTO, type Provider } from "@/shared/model";
import type { AgentRosterDTO } from "@/features/agents";
import type { ProjectDTO, TaskDTO } from "../domain/project-dto";
import type { ContextDocumentDTO, SkillDTO } from "@/features/knowledge";

const PROVIDERS: Provider[] = ["openai", "anthropic", "google", "opencode", "opencode_payg"];

export type ScrumProjectFacts = Pick<ProjectDTO,
  "id" | "code" | "name" | "summary" | "leadId" | "startDate" | "dueDate" | "daysLeft" |
  "memberIds" | "tasks" | "progress" | "expected" | "health" | "phases" | "phaseProgress" | "currentPhase" | "sprints" |
  "priorityLevel" | "kind" | "managementStyle" | "archivedAt"
> & Pick<ProjectDTO, "standupMin">;

export interface ScrumReadModel {
  project: ScrumProjectFacts;
  agents: AgentRosterDTO[];
  skills: SkillDTO[];
  lead: AgentRosterDTO | null;
  model: ModelDTO | null;
  models: ModelDTO[];
  contexts: ContextDocumentDTO[];
  sharedNotes: string;
  defaultUserAgent: string;
}

function toTask(row: typeof tasks.$inferSelect): TaskDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    assigneeId: row.assigneeId,
    title: row.title,
    status: TASK_STATUSES.includes(row.status as TaskDTO["status"]) ? row.status as TaskDTO["status"] : "todo",
    points: row.points,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Reads only the target project, its delivery inputs, and the lead's prompt context. */
export const scrumReadRepository = {
  async load(
    projectId: number,
    options: { includeArchived?: boolean; additionalModelAgentIds?: readonly number[] } = {},
  ): Promise<ScrumReadModel | null> {
    await Promise.all([ensureSeed(), ensureProjectLifecycle(), ensureSkillDefinitions(), ensureContextSeed(), ensureSprintHistory()]);
    const projectWhere = options.includeArchived
      ? eq(projects.id, projectId)
      : and(eq(projects.id, projectId), isNull(projects.archivedAt));
    const [projectRow, agents] = await Promise.all([
      db.select().from(projects).where(projectWhere).limit(1).then(([row]) => row),
      agentRosterRepository.listRoster() as Promise<AgentRosterDTO[]>,
    ]);
    if (!projectRow) return null;

    const [taskRows, memberRows, phaseRows, sprintRows, contextRows, sharedRows, requestOptions] = await Promise.all([
      db.select().from(tasks).where(eq(tasks.projectId, projectId)).orderBy(asc(tasks.id)),
      db.select().from(projectMembers).where(eq(projectMembers.projectId, projectId)),
      db.select().from(projectPhases).where(eq(projectPhases.projectId, projectId)).orderBy(asc(projectPhases.position)),
      db.select().from(projectSprints).where(eq(projectSprints.projectId, projectId)).orderBy(asc(projectSprints.sprintNumber)),
      db.select().from(contextDocuments).orderBy(asc(contextDocuments.audience), asc(contextDocuments.title)),
      db.select({ value: assistantSettings.value }).from(assistantSettings).where(eq(assistantSettings.key, SHARED_CONTEXT_KEY)).limit(1),
      getRequestOptions(),
    ]);
    const agentOrder = new Map(agents.map((agent, index) => [agent.id, index]));
    const memberIds = memberRows.map((member) => member.agentId).sort((a, b) => {
      if (a === projectRow.leadId) return -1;
      if (b === projectRow.leadId) return 1;
      return (agentOrder.get(a) ?? 0) - (agentOrder.get(b) ?? 0);
    });
    const projectTasks = taskRows.map(toTask);
    const progress = computeProgress(projectTasks);
    const expected = computeExpected(projectRow.startDate, projectRow.dueDate);
    const daysLeft = daysUntil(projectRow.dueDate);
    const phaseStatuses = SDLC_PHASES.map((meta) => {
      const row = phaseRows.find((candidate) => candidate.phase === meta.key);
      return row && isPhaseStatus(row.status) ? row.status : "pending";
    });
    const phases = SDLC_PHASES.map((meta, index) => {
      const row = phaseRows.find((candidate) => candidate.phase === meta.key);
      return {
        phase: meta.key,
        position: meta.position,
        name: meta.name,
        status: phaseStatuses[index],
        ownerId: row?.ownerId ?? projectRow.leadId,
        startedAt: row?.startedAt?.toISOString() ?? null,
        completedAt: row?.completedAt?.toISOString() ?? null,
        updatedAt: row?.updatedAt.toISOString() ?? "",
        reports: [],
      };
    });
    const sprintFacts: ProjectDTO["sprints"] = sprintRows.map((row) => ({
      id: row.id,
      sprintNumber: row.sprintNumber,
      startDate: row.startDate,
      endDate: row.endDate,
      committedPoints: row.committedPoints,
      completedPoints: row.completedPoints,
      status: row.status === "closed" ? "closed" : "active",
      snapshots: [],
    }));
    const memberIdSet = new Set(memberIds);
    const skillIds = [...new Set(agents.filter((agent) => memberIdSet.has(agent.id)).flatMap((agent) => agent.skillIds))];
    const skillRows = skillIds.length
      ? await db.select({ id: skills.id, name: skills.name, category: skills.category, definition: skills.definition })
          .from(skills).where(inArray(skills.id, skillIds)).orderBy(asc(skills.category), asc(skills.name))
      : [];
    const linkRows = skillIds.length
      ? await db.select({ agentId: agentSkills.agentId, skillId: agentSkills.skillId }).from(agentSkills)
          .where(inArray(agentSkills.agentId, [...memberIdSet]))
      : [];
    const skillsForPrompt: SkillDTO[] = skillRows.map((row) => ({
      id: row.id,
      name: row.name,
      category: row.category,
      definition: resolveSkillDefinition(row.name, row.definition),
      agentCount: linkRows.filter((link) => link.skillId === row.id).length,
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
    const lead = agents.find((agent) => agent.id === projectRow.leadId) ?? null;
    const modelAgentIds = new Set([projectRow.leadId, ...(options.additionalModelAgentIds ?? [])]);
    const modelIds = [...new Set(agents.filter((agent) => modelAgentIds.has(agent.id) && agent.modelId !== null).map((agent) => agent.modelId as number))];
    const modelRows = modelIds.length
      ? await db.select().from(aiModels).where(inArray(aiModels.id, modelIds)).orderBy(asc(aiModels.id))
      : [];
    const models: ModelDTO[] = modelRows.map((modelRow) => {
      const provider = PROVIDERS.includes(modelRow.provider as Provider) ? modelRow.provider as Provider : "openai";
      return {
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
      };
    });
    const model = lead?.modelId === null || lead?.modelId === undefined
      ? null
      : models.find((entry) => entry.id === lead.modelId) ?? null;
    const blocked = projectTasks.filter((task) => task.status === "blocked").length;
    const project: ScrumProjectFacts = {
      id: projectRow.id,
      code: projectRow.code,
      name: projectRow.name,
      summary: projectRow.summary,
      leadId: projectRow.leadId,
      startDate: projectRow.startDate,
      dueDate: projectRow.dueDate,
      daysLeft,
      standupMin: projectRow.standupMin,
      priorityLevel: projectRow.priorityLevel,
      kind: projectRow.kind === "bugfix" ? "bugfix" : "feature",
      managementStyle: normalizeManagementStyle(projectRow.managementStyle),
      archivedAt: projectRow.archivedAt?.toISOString() ?? null,
      memberIds,
      tasks: projectTasks,
      progress,
      expected,
      health: computeHealth(progress, expected, blocked, daysLeft),
      phases,
      phaseProgress: phaseProgress(phaseStatuses),
      currentPhase: currentPhaseKey(phaseStatuses),
      sprints: sprintFacts,
    };
    const shared = parseSharedContext(sharedRows[0]?.value);
    return { project, agents, skills: skillsForPrompt, lead, model, models, contexts, sharedNotes: shared.notes, defaultUserAgent: requestOptions.defaultUserAgent };
  },
};
