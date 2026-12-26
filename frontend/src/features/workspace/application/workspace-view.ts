import type { FinanceEntryDTO, ProjectBudgetDTO, RevenueEntryDTO } from "@/features/finance";
import type { ContextDocumentDTO, SharedContextDTO, SkillDTO } from "@/features/knowledge";
import type { AgentRosterDTO, RequestOptionsDTO } from "@/features/agents";
import type { ProjectDTO, ProjectPolicyDTO } from "@/features/projects";
import type { ModelDTO, Provider } from "@/shared/model";
import type { DepartmentDTO } from "../domain/departments";
import type { DressCodeDTO } from "../domain/dress-code";
import type { EnterpriseMode, EnterpriseResetDTO } from "../domain/enterprise-types";
import type { OfficeLayoutConfig } from "../domain/floor-plan";

/** The staff workspace aggregate: every feature's read model in one server-side view. */
export interface Workspace {
  enterpriseMode: EnterpriseMode;
  latestEnterpriseReset: EnterpriseResetDTO | null;
  agents: AgentRosterDTO[];
  departments: DepartmentDTO[];
  dressCode: DressCodeDTO | null;
  officeLayout: OfficeLayoutConfig;
  models: ModelDTO[];
  skills: SkillDTO[];
  projects: ProjectDTO[];
  /** Which providers have an API key on the server. Booleans only — keys never leave the server. */
  connections: Record<Provider, boolean>;
  /** Key slots, custom-header and User-Agent settings for the CEO console. */
  requestOptions: RequestOptionsDTO;
  /** Projects-per-bot limit and other project policy, set in the CEO console. */
  projectPolicy: ProjectPolicyDTO;
  /** Markdown context documents, each scoped to a minimum rank. */
  contexts: ContextDocumentDTO[];
  /** The shared context configuration every bot receives. */
  sharedContext: SharedContextDTO;
  /** Approved budgets and labour rates, one row per project that has one. */
  budgets: ProjectBudgetDTO[];
  /** The append-only cost ledger, newest first. */
  financeEntries: FinanceEntryDTO[];
  /** The append-only revenue ledger, newest first. */
  revenueEntries: RevenueEntryDTO[];
}
