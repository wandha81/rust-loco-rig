import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { ensureContextSeed, ensureSkillDefinitions } from "@/features/knowledge/server/seed-actions";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import { aiModels, assistantSettings, contextDocuments, projects, skills, tasks } from "@/platform/db/schema/index";
import { agentRosterRepository } from "@/features/agents";
import { defaultOfficeLayout, normalizeOfficeLayout, type OfficeLayoutConfig } from "@/features/workspace";
import type { ModelDTO, Provider, TaskStatus } from "@/shared/model";
import type { AgentRosterDTO } from "@/features/agents";
import type { ContextDocumentDTO, SkillDTO } from "@/features/knowledge";
import { isRank } from "@/shared/rank";;
import { parseSharedContext, SHARED_CONTEXT_KEY } from "@/features/knowledge";
import { resolveSkillDefinition } from "@/features/knowledge";
import { normalizeHeaders, resolveKey } from "@/platform/ai/request-shaping";
import { keySlotIndexFor } from "@/platform/ai/provider-slots";
import { getRequestOptions } from "@/features/agents/server/request-actions";
import { TASK_STATUSES } from "@/shared/model";
import type { RequestOptionsDTO } from "@/features/agents";

const PROVIDERS: Provider[] = ["openai", "anthropic", "google", "opencode", "opencode_payg"];

export interface MeetingTaskFact {
  assigneeId: number | null;
  title: string;
  status: TaskStatus;
  projectName: string;
}

/** Inputs consumed by `conveneMeeting`, without the aggregate project/activity/meeting DTOs. */
export interface ConveneMeetingReadModel {
  agents: AgentRosterDTO[];
  models: ModelDTO[];
  hasConfiguredModelKey: boolean;
  skills: SkillDTO[];
  tasks: MeetingTaskFact[];
  officeLayout: OfficeLayoutConfig;
  contexts: ContextDocumentDTO[];
  sharedNotes: string;
  requestOptions: Pick<RequestOptionsDTO, "defaultUserAgent">;
}

function loadOfficeLayout(value: string | undefined): OfficeLayoutConfig {
  if (!value) return defaultOfficeLayout();
  try {
    return normalizeOfficeLayout(JSON.parse(value) as unknown);
  } catch {
    return defaultOfficeLayout();
  }
}

/** Purpose-specific reads for meeting caller/attendee resolution, transcript facts and model calls. */
export const conveneMeetingReadRepository = {
  async load(): Promise<ConveneMeetingReadModel> {
    await Promise.all([ensureSeed(), ensureContextSeed(), ensureSkillDefinitions()]);
    const [agents, optionRows, sharedRows] = await Promise.all([
      agentRosterRepository.listRoster() as Promise<AgentRosterDTO[]>,
      db.select({ value: assistantSettings.value }).from(assistantSettings)
        .where(eq(assistantSettings.key, "office_layout")).limit(1),
      db.select({ value: assistantSettings.value }).from(assistantSettings)
        .where(eq(assistantSettings.key, SHARED_CONTEXT_KEY)).limit(1),
    ]);
    const modelIds = [...new Set(agents.flatMap((agent) => agent.modelId === null ? [] : [agent.modelId]))];
    const skillIds = [...new Set(agents.flatMap((agent) => agent.skillIds))];
    const [modelRows, keyRows, skillRows, contextRows, taskRows, requestOptions] = await Promise.all([
      modelIds.length
        ? db.select().from(aiModels).where(inArray(aiModels.id, modelIds)).orderBy(asc(aiModels.id))
        : Promise.resolve([]),
      db.select({ provider: aiModels.provider, keySlot: aiModels.keySlot }).from(aiModels),
      skillIds.length
        ? db.select({ id: skills.id, name: skills.name, category: skills.category, definition: skills.definition })
            .from(skills).where(inArray(skills.id, skillIds)).orderBy(asc(skills.category), asc(skills.name))
        : Promise.resolve([]),
      db.select().from(contextDocuments).orderBy(asc(contextDocuments.audience), asc(contextDocuments.title)),
      db.select({
        projectId: tasks.projectId,
        assigneeId: tasks.assigneeId,
        title: tasks.title,
        status: tasks.status,
        projectName: projects.name,
      }).from(tasks).innerJoin(projects, eq(projects.id, tasks.projectId))
        .orderBy(asc(tasks.projectId), asc(tasks.id)),
      getRequestOptions(),
    ]);
    const providerFor = (value: string): Provider => PROVIDERS.includes(value as Provider) ? value as Provider : "openai";
    const hasConfiguredModelKey = keyRows.some((row) => resolveKey({ provider: providerFor(row.provider), keySlot: row.keySlot }) !== null);
    const models: ModelDTO[] = modelRows.map((row) => {
      const provider = providerFor(row.provider);
      return {
        id: row.id,
        label: row.label,
        provider,
        baseUrl: row.baseUrl,
        apiType: row.apiType === "responses" || row.apiType === "chat_completions" ? row.apiType : null,
        modelId: row.modelId,
        note: row.note,
        keySlotIndex: keySlotIndexFor(provider, row.keySlot),
        headers: normalizeHeaders(row.headers),
        userAgent: row.userAgent,
      };
    });
    const skillCounts = new Map<number, number>();
    for (const agent of agents) for (const skillId of agent.skillIds) skillCounts.set(skillId, (skillCounts.get(skillId) ?? 0) + 1);
    const skillDTOs: SkillDTO[] = skillRows.map((row) => ({
      id: row.id,
      name: row.name,
      category: row.category,
      definition: resolveSkillDefinition(row.name, row.definition),
      agentCount: skillCounts.get(row.id) ?? 0,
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
    return {
      agents,
      models,
      hasConfiguredModelKey,
      skills: skillDTOs,
      tasks: taskRows.map((row) => ({
        assigneeId: row.assigneeId,
        title: row.title,
        status: TASK_STATUSES.includes(row.status as TaskStatus) ? row.status as TaskStatus : "todo",
        projectName: row.projectName,
      })),
      officeLayout: loadOfficeLayout(optionRows[0]?.value),
      contexts,
      sharedNotes: parseSharedContext(sharedRows[0]?.value).notes,
      requestOptions: { defaultUserAgent: requestOptions.defaultUserAgent },
    };
  },
};
