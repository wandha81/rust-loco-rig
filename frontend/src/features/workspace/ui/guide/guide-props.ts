import type { AgentRosterDTO } from "@/features/agents";
import type { ProjectDTO } from "@/features/projects";
import type { ContextDocumentDTO, SharedContextDTO, SkillDTO } from "@/features/knowledge";
import type { FinanceEntryDTO, ProjectBudgetDTO, RevenueEntryDTO } from "@/features/finance";

/** Feature-owned view model for the guide (moved out of the app page-contracts aggregate in WP4 slice 4c). */
export interface GuideWorkspaceProps {
  agents: Pick<AgentRosterDTO, "rank">[];
  projects: ProjectDTO[];
  skills: Pick<SkillDTO, "definition" | "agentCount">[];
  contexts: ContextDocumentDTO[];
  budgets: Pick<ProjectBudgetDTO, "budgetMinor">[];
  financeEntries: Pick<FinanceEntryDTO, "amountMinor">[];
  revenueEntries: Pick<RevenueEntryDTO, "amountMinor">[];
  sharedContext: Pick<SharedContextDTO, "includeProjects" | "includeActivity" | "includeMeetings" | "notes">;
}
