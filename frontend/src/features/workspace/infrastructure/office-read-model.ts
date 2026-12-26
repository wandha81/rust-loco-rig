import "server-only";
import { asc } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { ensureSeed } from "./demo-seed";
import { ensureSkillDefinitions } from "@/features/knowledge/server/seed-actions";
import { aiModels, skills, agentSkills } from "@/platform/db/schema/index";
import { agentRosterRepository } from "@/features/agents";
import { getConnections } from "@/ai/model/gateway";
import { normalizeHeaders } from "@/platform/ai/request-shaping";
import { keySlotIndexFor } from "@/platform/ai/provider-slots";
import { getRequestOptions } from "@/features/agents/server/request-actions";
import { resolveSkillDefinition } from "@/features/knowledge";
import type { DressCodeDTO } from "../domain/dress-code";
import type { DepartmentDTO } from "../domain/departments";
import type { ModelDTO, Provider } from "@/shared/model";
import type { RequestOptionsDTO } from "@/features/agents";
import type { AgentRosterDTO } from "@/features/agents";
import type { SkillDTO } from "@/features/knowledge";
import type { OfficeLayoutConfig } from "../domain/floor-plan";
import { workspaceFloorplanRepository } from "./floorplan";
import { loadDepartments } from "./departments";

const PROVIDERS: Provider[] = ["openai", "anthropic", "google", "opencode", "opencode_payg"];

export interface OfficeReadModel {
  agents: AgentRosterDTO[];
  models: ModelDTO[];
  skills: SkillDTO[];
  dressCode: DressCodeDTO | null;
  officeLayout: OfficeLayoutConfig;
  requestOptions: RequestOptionsDTO;
}

export interface AgentConsoleReadModel extends OfficeReadModel {
  departments: DepartmentDTO[];
  connections: Record<ModelDTO["provider"], boolean>;
}

/** Office-only agent, project, model, skill and floor-plan inputs. */
export const officeReadRepository = {
  async load(): Promise<OfficeReadModel> {
    await ensureSeed();
    await ensureSkillDefinitions();
    const [agents, models, skillRows, links, floorplan, requestOptions] = await Promise.all([
      agentRosterRepository.listRoster() as Promise<AgentRosterDTO[]>,
      db.select().from(aiModels).orderBy(asc(aiModels.id)),
      db.select().from(skills).orderBy(asc(skills.category), asc(skills.name)),
      db.select().from(agentSkills),
      workspaceFloorplanRepository.loadLayoutAndDressCode(),
      getRequestOptions(),
    ]);
    const activeIds = new Set(agents.map((agent) => agent.id));
    const modelDTOs: ModelDTO[] = models.map((row) => {
      const provider = PROVIDERS.includes(row.provider as Provider) ? row.provider as Provider : "openai";
      return {
        id: row.id, label: row.label, provider, baseUrl: row.baseUrl,
        apiType: row.apiType === "responses" || row.apiType === "chat_completions" ? row.apiType : null,
        modelId: row.modelId, note: row.note, keySlotIndex: keySlotIndexFor(provider, row.keySlot),
        headers: normalizeHeaders(row.headers), userAgent: row.userAgent,
      };
    });
    const skillDTOs: SkillDTO[] = skillRows.map((row) => ({
      id: row.id, name: row.name, category: row.category, definition: resolveSkillDefinition(row.name, row.definition),
      agentCount: links.filter((link) => link.skillId === row.id && activeIds.has(link.agentId)).length,
      slug: row.slug ?? null, license: row.license ?? null, compatibility: row.compatibility ?? null,
      allowedTools: row.allowedTools ?? null, skillFilePath: row.skillFilePath ?? null,
    }));
    return {
      agents,
      models: modelDTOs,
      skills: skillDTOs,
      dressCode: floorplan.dressCode ?? null,
      officeLayout: floorplan.officeLayout,
      requestOptions,
    };
  },
};

/** Agent-console inputs, with only the extra department and administration settings it displays. */
export const agentConsoleReadRepository = {
  async load(): Promise<AgentConsoleReadModel> {
    const office = await officeReadRepository.load();
    return {
      ...office,
      departments: await loadDepartments(),
      connections: getConnections(),
    };
  },
};
