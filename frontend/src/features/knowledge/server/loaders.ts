import "server-only";
import { cache } from "react";
import { agentRosterRepository } from "@/features/agents";
import { skillQueryRepository } from "../infrastructure/skill-queries";
import type { AgentRosterDTO } from "@/features/agents";
import type { SkillDTO } from "../domain/knowledge-dto";

export interface SkillsPageData {
  skills: SkillDTO[];
  agents: AgentRosterDTO[];
}

/**
 * Loads the narrow data model for `/skills`.
 * Cached request-locally, query budget: 3 tables (skills, agents, agentSkills <= 6).
 */
export const loadSkillsData = cache(async (): Promise<SkillsPageData> => {
  const agents = await agentRosterRepository.listRoster();
  const countMap = new Map<number, number>();
  for (const agent of agents) {
    for (const skillId of agent.skillIds) {
      countMap.set(skillId, (countMap.get(skillId) ?? 0) + 1);
    }
  }

  const skills = await skillQueryRepository.listSkills(countMap);
  return {
    skills,
    agents,
  };
});
