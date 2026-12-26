/**
 * DeepAgent specialist candidates (extracted from `deepagent-reports.ts`):
 * provider-model resolution and project-member candidate loading/selection.
 */
import "server-only";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { scoreDeepAgentSpecialist } from "../domain/report-specialist-score";
import { agentAsyncTaskEvents, agentAsyncTasks, agentSkills, agents, aiModels, deepagentRunBindings, projectMembers, projects, skills } from "@/platform/db/schema/index";
import { type Provider } from "@/shared/model";
import { PROVIDERS } from "@/shared/model";
import { isRank, rankLevel, type Rank } from "@/shared/rank";
import { isSdlcPhaseKey, phaseMeta, type PhaseFacts, type SdlcPhaseKey } from "@/shared/sdlc";
import { resolveKey } from "@/platform/ai/request-shaping";
import { MAX_DEEPAGENT_SPECIALISTS } from "@/platform/ai/report-guard";
import type { ProviderModel } from "@/ai/model/gateway";
import { clean } from "./deepagent-report-briefs";

export const MAX_PROJECT_MEMBER_SCAN = 100;

export const MAX_MEMBER_SKILL_ROWS = MAX_PROJECT_MEMBER_SCAN * 25;

export const MAX_SPECIALIST_NAME_CHARS = 120;
export const MAX_SPECIALIST_TITLE_CHARS = 120;
export const MAX_SPECIALIST_DEPARTMENT_CHARS = 120;
export const MAX_SPECIALIST_PERSONA_CHARS = 2_000;

export interface SkillProfile {
  name: string;
  slug: string | null;
  definition: string;
}

export interface ProjectMemberCandidate {
  id: number;
  name: string;
  title: string;
  rank: Rank;
  tier: string;
  department: string;
  persona: string;
  modelId: number | null;
  skills: SkillProfile[];
}

export interface ResolvedProviderModel {
  id: number;
  label: string;
  target: ProviderModel;
}

export async function loadProviderModels(ids: readonly number[]): Promise<Map<number, ResolvedProviderModel>> {
  const uniqueIds = [...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0))];
  if (!uniqueIds.length) return new Map();
  const rows = await db
    .select({
      id: aiModels.id,
      label: aiModels.label,
      provider: aiModels.provider,
      modelId: aiModels.modelId,
      baseUrl: aiModels.baseUrl,
      apiType: aiModels.apiType,
      keySlot: aiModels.keySlot,
      headers: aiModels.headers,
      userAgent: aiModels.userAgent,
    })
    .from(aiModels)
    .where(inArray(aiModels.id, uniqueIds))
    .limit(uniqueIds.length);
  const result = new Map<number, ResolvedProviderModel>();
  for (const row of rows) {
    if (!(PROVIDERS as readonly string[]).includes(row.provider) || !row.modelId.trim()) continue;
    const target: ProviderModel = {
      provider: row.provider as Provider,
      modelId: row.modelId,
      baseUrl: row.baseUrl,
      apiType: row.apiType === "responses" || row.apiType === "chat_completions" ? row.apiType : null,
      keySlot: row.keySlot,
      headers: row.headers,
      userAgent: row.userAgent,
    };
    // No model without a server-resolved credential slot is compiled into the graph.
    if (!resolveKey(target)) continue;
    result.set(row.id, { id: row.id, label: clean(row.label, 120), target });
  }
  return result;
}

export async function resolveProjectMembers(projectId: number): Promise<ProjectMemberCandidate[] | null> {
  const rows = await db
    .select({
      id: agents.id,
      name: agents.name,
      title: agents.title,
      rank: agents.rank,
      tier: agents.tier,
      department: agents.department,
      persona: agents.persona,
      modelId: agents.modelId,
      isRetired: agents.isRetired,
      isOwner: agents.isOwner,
    })
    .from(projectMembers)
    .innerJoin(projects, eq(projectMembers.projectId, projects.id))
    .innerJoin(agents, eq(projectMembers.agentId, agents.id))
    .where(and(
      eq(projectMembers.projectId, projectId),
      isNull(projects.archivedAt),
      eq(agents.isRetired, false),
    ))
    .orderBy(agents.id)
    .limit(MAX_PROJECT_MEMBER_SCAN + 1);
  if (rows.length > MAX_PROJECT_MEMBER_SCAN) return null;

  const eligible = rows.filter((row): row is typeof row & { rank: Rank } =>
    !row.isRetired && !row.isOwner && isRank(row.rank) && rankLevel(row.rank) > rankLevel("cto"));
  if (!eligible.length) return [];
  const candidateIds = eligible.map((candidate) => candidate.id);
  const skillRows = await db
    .select({ agentId: agentSkills.agentId, name: skills.name, slug: skills.slug, definition: skills.definition })
    .from(agentSkills)
    .innerJoin(skills, eq(agentSkills.skillId, skills.id))
    .where(inArray(agentSkills.agentId, candidateIds))
    .orderBy(asc(skills.name))
    .limit(MAX_MEMBER_SKILL_ROWS + 1);
  if (skillRows.length > MAX_MEMBER_SKILL_ROWS) return null;

  const skillsByAgent = new Map<number, SkillProfile[]>();
  for (const row of skillRows) {
    const entries = skillsByAgent.get(row.agentId) ?? [];
    if (entries.length < 25) {
      entries.push({
        name: clean(row.name, 80),
        slug: row.slug ? clean(row.slug, 64) : null,
        definition: clean(row.definition, 500),
      });
      skillsByAgent.set(row.agentId, entries);
    }
  }
  return eligible.map((row) => ({
    id: row.id,
    name: clean(row.name, MAX_SPECIALIST_NAME_CHARS),
    title: clean(row.title, MAX_SPECIALIST_TITLE_CHARS),
    rank: row.rank,
    tier: clean(row.tier, 40),
    department: clean(row.department, MAX_SPECIALIST_DEPARTMENT_CHARS),
    persona: clean(row.persona, MAX_SPECIALIST_PERSONA_CHARS),
    modelId: row.modelId,
    skills: skillsByAgent.get(row.id) ?? [],
  }));
}

export function selectRelevantCandidates(input: {
  phase: SdlcPhaseKey;
  facts: PhaseFacts;
  candidates: readonly ProjectMemberCandidate[];
  models: ReadonlyMap<number, ResolvedProviderModel>;
}): Array<{ candidate: ProjectMemberCandidate; model: ResolvedProviderModel }> {
  const meta = phaseMeta(input.phase);
  const intent = [
    meta.name,
    meta.goal,
    meta.deliverable,
    meta.reviewFocus,
    ...meta.activities,
    ...input.facts.tasks.slice(0, 20).map((task) => task.title.slice(0, 140)),
  ].join(" ").slice(0, 4_000);
  return input.candidates
    .map((candidate) => ({
      candidate,
      score: scoreDeepAgentSpecialist({ phase: input.phase, intent, candidate }),
    }))
    .filter((entry) => entry.score > 0 && entry.candidate.modelId !== null && input.models.has(entry.candidate.modelId))
    .sort((a, b) => b.score - a.score
      || rankLevel(a.candidate.rank) - rankLevel(b.candidate.rank)
      || a.candidate.id - b.candidate.id)
    .slice(0, MAX_DEEPAGENT_SPECIALISTS)
    .map((entry) => ({ candidate: entry.candidate, model: input.models.get(entry.candidate.modelId!)! }));
}
