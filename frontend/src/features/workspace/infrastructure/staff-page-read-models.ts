import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agentRosterRepository } from "@/features/agents";
import { ensureContextSeed, ensureSkillDefinitions } from "@/features/knowledge/server/seed-actions";
import { ensureSeed } from "./demo-seed";
import { agents, aiModels, appState, assistantSettings, contextDocuments, enterpriseResets, projects, skills, agentSkills } from "@/platform/db/schema/index";
import { parseSharedContext, SHARED_CONTEXT_KEY } from "@/features/knowledge";
import { isRank } from "@/shared/rank";;
import { getConnections } from "@/ai/model/gateway";
import { normalizeHeaders } from "@/platform/ai/request-shaping";
import { keySlotIndexFor } from "@/platform/ai/provider-slots";
import { getRequestOptions } from "@/features/agents/server/request-actions";
import { resolveSkillDefinition } from "@/features/knowledge";
import { loadDepartments } from "./departments";
import type { ModelDTO, Provider } from "@/shared/model";
import type { EnterpriseResetDTO } from "../domain/enterprise-types";
import type { AgentRosterDTO } from "@/features/agents";
import type { ProjectDTO } from "@/features/projects";
import type { ContextDocumentDTO, SharedContextDTO, SkillDTO } from "@/features/knowledge";

const PROVIDERS: Provider[] = ["openai", "anthropic", "google", "opencode", "opencode_payg"];

function toModel(row: typeof aiModels.$inferSelect): ModelDTO {
  const provider = PROVIDERS.includes(row.provider as Provider) ? row.provider as Provider : "openai";
  return {
    id: row.id, label: row.label, provider, baseUrl: row.baseUrl,
    apiType: row.apiType === "responses" || row.apiType === "chat_completions" ? row.apiType : null,
    modelId: row.modelId, note: row.note, keySlotIndex: keySlotIndexFor(provider, row.keySlot),
    headers: normalizeHeaders(row.headers), userAgent: row.userAgent,
  };
}

async function readContexts(agentsList: AgentRosterDTO[]): Promise<ContextDocumentDTO[]> {
  const rows = await db.select().from(contextDocuments).orderBy(asc(contextDocuments.audience), asc(contextDocuments.title));
  const nameById = new Map(agentsList.map((agent) => [agent.id, agent.name]));
  return rows.map((row) => ({
    id: row.id, title: row.title, body: row.body,
    audience: isRank(row.audience) ? row.audience : "staff",
    authorId: row.authorId, authorName: row.authorId === null ? "System" : nameById.get(row.authorId) ?? "System",
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  }));
}

export interface ContextConsoleReadModel {
  agents: AgentRosterDTO[];
  departments: Awaited<ReturnType<typeof loadDepartments>>;
  contexts: ContextDocumentDTO[];
  sharedContext: SharedContextDTO;
}

/** Inputs for the interactive context preview, excluding unrelated finance and office records. */
export const contextConsoleReadRepository = {
  async load(): Promise<ContextConsoleReadModel> {
    await ensureContextSeed();
    const [agentsList, [sharedRow]] = await Promise.all([
      agentRosterRepository.listRoster() as Promise<AgentRosterDTO[]>,
      db.select({ value: assistantSettings.value }).from(assistantSettings).where(eq(assistantSettings.key, SHARED_CONTEXT_KEY)).limit(1),
    ]);
    const [contexts, departmentRows] = await Promise.all([
      readContexts(agentsList),
      loadDepartments(),
    ]);
    return { agents: agentsList, departments: departmentRows, contexts, sharedContext: parseSharedContext(sharedRow?.value) };
  },
};

export interface ProjectDashboardReadModel {
  models: ModelDTO[];
  connections: Record<Provider, boolean>;
  requestOptions: Pick<Awaited<ReturnType<typeof getRequestOptions>>, "keySlots">;
  enterpriseMode: "demo" | "clean";
}

/** Project-dashboard inputs, including only model readiness and enterprise-mode settings. */
export const projectDashboardReadRepository = {
  async load(): Promise<ProjectDashboardReadModel> {
    await ensureSeed();
    const [modelRows, requestOptions, [modeRow]] = await Promise.all([
      db.select().from(aiModels).orderBy(asc(aiModels.id)),
      getRequestOptions(),
      db.select({ value: appState.value }).from(appState).where(eq(appState.key, "enterprise-mode")).limit(1),
    ]);
    return {
      models: modelRows.map(toModel), connections: getConnections(),
      requestOptions: { keySlots: requestOptions.keySlots }, enterpriseMode: modeRow?.value === "clean" ? "clean" : "demo",
    };
  },
};

export interface AuditOptionsReadModel { agents: AgentRosterDTO[]; projects: Pick<ProjectDTO, "id" | "code" | "name">[] }

/** Lightweight actor and project options for audit filtering and operator validation. */
export const auditOptionsReadRepository = {
  async load(): Promise<AuditOptionsReadModel> {
    await ensureSeed();
    const [agentsList, rows] = await Promise.all([
      agentRosterRepository.listRoster() as Promise<AgentRosterDTO[]>,
      db.select({ id: projects.id, code: projects.code, name: projects.name }).from(projects).orderBy(asc(projects.id)),
    ]);
    return { agents: agentsList, projects: rows };
  },
};

export interface EnterpriseLifecycleReadModel {
  enterpriseMode: "demo" | "clean";
  latestEnterpriseReset: EnterpriseResetDTO | null;
  activeProjects: number;
  retireCount: number;
}

/** Counters and latest transition shown by the clean-start control. */
export const enterpriseLifecycleReadRepository = {
  async load(): Promise<EnterpriseLifecycleReadModel> {
    await ensureSeed();
    const [modeRows, resetRows, projectRows, staffRows] = await Promise.all([
      db.select({ value: appState.value }).from(appState).where(eq(appState.key, "enterprise-mode")).limit(1),
      db.select().from(enterpriseResets).orderBy(desc(enterpriseResets.createdAt)).limit(1),
      db.select({ archivedAt: projects.archivedAt }).from(projects),
      db.select({ isOwner: agents.isOwner, tier: agents.tier }).from(agents).where(eq(agents.isRetired, false)),
    ]);
    const reset = resetRows[0];
    const latestEnterpriseReset: EnterpriseResetDTO | null = reset && (reset.scope === "clean_projects" || reset.scope === "clean_enterprise") ? {
      mode: "clean", scope: reset.scope, note: reset.note, actorName: reset.actorName, createdAt: reset.createdAt.toISOString(),
    } : null;
    return {
      enterpriseMode: modeRows[0]?.value === "clean" ? "clean" : "demo",
      latestEnterpriseReset,
      activeProjects: projectRows.filter((project) => project.archivedAt === null).length,
      retireCount: staffRows.filter((agent) => !agent.isOwner && agent.tier !== "concierge" && agent.tier !== "security").length,
    };
  },
};

export interface GuideReadModel {
  skills: Pick<SkillDTO, "definition" | "agentCount">[];
  contexts: ContextDocumentDTO[];
  sharedContext: Pick<SharedContextDTO, "includeProjects" | "includeActivity" | "includeMeetings" | "notes">;
}

/** Live counts and context examples used by the product guide. */
export const guideReadRepository = {
  async load(): Promise<GuideReadModel> {
    await ensureSeed();
    await ensureSkillDefinitions();
    await ensureContextSeed();
    const [skillRows, links, agentsList, [sharedRow]] = await Promise.all([
      db.select().from(skills).orderBy(asc(skills.category), asc(skills.name)),
      db.select().from(agentSkills),
      agentRosterRepository.listRoster() as Promise<AgentRosterDTO[]>,
      db.select({ value: assistantSettings.value }).from(assistantSettings).where(eq(assistantSettings.key, SHARED_CONTEXT_KEY)).limit(1),
    ]);
    const activeAgents = new Set(agentsList.map((agent) => agent.id));
    const mappedSkills: SkillDTO[] = skillRows.map((row) => ({
      id: row.id, name: row.name, category: row.category, definition: resolveSkillDefinition(row.name, row.definition),
      agentCount: links.filter((link) => link.skillId === row.id && activeAgents.has(link.agentId)).length,
    }));
    return {
      skills: mappedSkills.map(({ definition, agentCount }) => ({ definition, agentCount })),
      contexts: await readContexts(agentsList),
      sharedContext: parseSharedContext(sharedRow?.value),
    };
  },
};
