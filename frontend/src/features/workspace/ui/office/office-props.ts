import type { OfficeLayoutConfig } from "@/features/workspace";
import type { DressCodeDTO } from "../../domain/dress-code";
import type { ModelDTO } from "@/shared/model";
import type { RequestOptionsDTO } from "@/features/agents";
import type { AgentRosterDTO } from "@/features/agents";
import type { ProjectDTO } from "@/features/projects";
import type { SkillDTO } from "@/features/knowledge";

/** Feature-owned view model for the virtual office (moved out of the app page-contracts aggregate in WP4 slice 4c). */
export interface OfficeWorkspaceProps {
  agents: AgentRosterDTO[];
  projects: ProjectDTO[];
  models: ModelDTO[];
  skills: SkillDTO[];
  dressCode: DressCodeDTO | null;
  officeLayout: OfficeLayoutConfig;
  requestOptions: Pick<RequestOptionsDTO, "keySlots">;
}
