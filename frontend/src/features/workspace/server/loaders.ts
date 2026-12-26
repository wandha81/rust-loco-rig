import "server-only";
import { cache } from "react";
import { agentRosterRepository } from "@/features/agents";
import { workspaceFloorplanRepository } from "../infrastructure/floorplan";
import type { DepartmentDTO, OfficeLayoutConfig, Workspace } from "@/features/workspace";
import { getDressCodeDays } from "../infrastructure/dress-code";
import { composeSharedContext, contextPromptBlock } from "@/features/knowledge";
import { getMeetings } from "@/features/meetings/server/read-actions";
import type { Rank } from "@/shared/rank";
import type { DressCodeDTO } from "../domain/dress-code";
import type { AgentRosterDTO } from "@/features/agents";

export interface FloorplanPageData {
  agents: AgentRosterDTO[];
  officeLayout: OfficeLayoutConfig;
  dressCode?: DressCodeDTO;
}

/**
 * Loads the active agents needed for the visitors page.
 * Cached request-locally, query budget: 2 tables (agents, agentSkills <= 6).
 */
export const loadVisitorsAgents = cache(async (): Promise<AgentRosterDTO[]> => {
  return agentRosterRepository.listRoster();
});

/**
 * Loads the narrow data model for `/floorplan`.
 * Cached request-locally, query budget: 4 tables (agents, agentSkills, assistantSettings, dressCodeDays <= 6).
 */
export const loadFloorplanData = cache(async (): Promise<FloorplanPageData> => {
  const [agents, { officeLayout, dressCode }] = await Promise.all([
    loadVisitorsAgents(),
    workspaceFloorplanRepository.loadLayoutAndDressCode(),
  ]);

  return {
    agents,
    officeLayout,
    dressCode,
  };
});

export interface StaffingPageData {
  departments: DepartmentDTO[];
  agents: AgentRosterDTO[];
  dressCodeDays: DressCodeDTO[];
}

/**
 * Loads the narrow data model for `/staffing`.
 * Cached request-locally, query budget: 4 tables (agents, agentSkills, departments, dressCodeDays <= 6).
 */
export const loadStaffingData = cache(async (): Promise<StaffingPageData> => {
  const { loadDepartments } = await import("../infrastructure/departments");

  const [agents, dressCodeDays, departmentRows] = await Promise.all([
    loadVisitorsAgents(),
    getDressCodeDays(),
    loadDepartments(),
  ]);

  return {
    departments: departmentRows,
    agents,
    dressCodeDays,
  };
});

/**
 * The context block for one model call: the shared Markdown document composed from the
 * live workspace, followed by the documents this bot's rank is allowed to read.
 * Trimmed to a size a prompt can carry; the Guide shows the untrimmed version.
 */
export async function getContextPrompt(workspace: Workspace, rank: Rank, maxChars = 7000): Promise<string> {
  const meetings = workspace.sharedContext.includeMeetings ? await getMeetings(workspace, 12) : [];
  const shared = composeSharedContext({
    shared: workspace.sharedContext,
    projects: workspace.projects,
    agents: workspace.agents,
    departments: workspace.departments,
    meetings,
  });
  return contextPromptBlock({ shared, documents: workspace.contexts, rank }).slice(0, maxChars);
}
