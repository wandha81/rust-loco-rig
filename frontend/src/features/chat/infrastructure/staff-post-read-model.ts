import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { ensureContextSeed, ensureSkillDefinitions } from "@/features/knowledge/server/seed-actions";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import { aiModels, assistantSettings, contextDocuments, projects, skills, tasks } from "@/platform/db/schema/index";
import { agentRosterRepository } from "@/features/agents";
import type { AgentRosterDTO } from "@/features/agents";
import type { ContextDocumentDTO, SkillDTO } from "@/features/knowledge";
import type { StaffChatTaskFact } from "../domain/chat-dto";
import { parseSharedContext, SHARED_CONTEXT_KEY } from "@/features/knowledge";
import { isRank } from "@/shared/rank";;
import { resolveSkillDefinition } from "@/features/knowledge";
import { normalizeHeaders } from "@/platform/ai/request-shaping";
import { keySlotIndexFor } from "@/platform/ai/provider-slots";
import { getRequestOptions } from "@/features/agents/server/request-actions";
import type { ModelDTO, Provider } from "@/shared/model";

const PROVIDERS: Provider[] = ["openai", "anthropic", "google", "opencode", "opencode_payg"];
const OPEN_TASK_STATUSES = ["todo", "in_progress", "review", "blocked"] as const;

export interface StaffChatReadModel {
  agent: AgentRosterDTO;
  agents: AgentRosterDTO[];
  model: ModelDTO | null;
  skills: SkillDTO[];
  contexts: ContextDocumentDTO[];
  sharedNotes: string;
  tasks: StaffChatTaskFact[];
  defaultUserAgent: string;
}

/** Staff chat prompt inputs; intentionally excludes aggregate workspace/portfolio/activity context. */
export const staffChatReadRepository = {
  async load(agentId: number): Promise<StaffChatReadModel | null> {
    await Promise.all([ensureSeed(), ensureContextSeed(), ensureSkillDefinitions()]);
    const roster = await agentRosterRepository.listRoster() as AgentRosterDTO[];
    const agent = roster.find((entry) => entry.id === agentId);
    if (!agent) return null;

    const [modelRow, skillRows, contextRows, sharedRows, taskRows, requestOptions] = await Promise.all([
      agent.modelId === null
        ? Promise.resolve(undefined)
        : db.select().from(aiModels).where(eq(aiModels.id, agent.modelId)).limit(1).then(([row]) => row),
      agent.skillIds.length
        ? db.select({ id: skills.id, name: skills.name, category: skills.category, definition: skills.definition })
            .from(skills).where(inArray(skills.id, agent.skillIds)).orderBy(asc(skills.category), asc(skills.name))
        : Promise.resolve([]),
      db.select().from(contextDocuments).orderBy(contextDocuments.audience, contextDocuments.title),
      db.select({ value: assistantSettings.value }).from(assistantSettings)
        .where(eq(assistantSettings.key, SHARED_CONTEXT_KEY)).limit(1),
      db.select({
        title: tasks.title,
        status: tasks.status,
        points: tasks.points,
        projectCode: projects.code,
        projectName: projects.name,
        updatedAt: tasks.updatedAt,
      }).from(tasks).innerJoin(projects, eq(projects.id, tasks.projectId))
        .where(and(eq(tasks.assigneeId, agentId), inArray(tasks.status, [...OPEN_TASK_STATUSES])))
        .orderBy(desc(tasks.updatedAt)).limit(10),
      getRequestOptions(),
    ]);

    const provider = PROVIDERS.includes(modelRow?.provider as Provider) ? modelRow?.provider as Provider : "openai";
    const model = modelRow ? {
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
    } satisfies ModelDTO : null;
    const skillsForAgent: SkillDTO[] = skillRows.map((skill) => ({
      id: skill.id,
      name: skill.name,
      category: skill.category,
      definition: resolveSkillDefinition(skill.name, skill.definition),
      agentCount: 1,
      slug: null,
      license: null,
      compatibility: null,
      allowedTools: null,
      skillFilePath: null,
    }));
    const nameById = new Map(roster.map((entry) => [entry.id, entry.name]));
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
    const shared = parseSharedContext(sharedRows[0]?.value);
    return {
      agent,
      agents: roster,
      model,
      skills: skillsForAgent,
      contexts,
      sharedNotes: shared.notes,
      tasks: taskRows.map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() })),
      defaultUserAgent: requestOptions.defaultUserAgent,
    };
  },
};
