import type { DepartmentDTO } from "@/features/workspace";
import type { DressCodeDTO } from "@/features/workspace";
import type { ModelDTO, Provider } from "@/shared/model";
import type { ProjectPolicyDTO } from "@/features/projects";
import type { RequestOptionsDTO } from "../domain/defaults";
import type { AgentRosterDTO } from "../domain/roster-dto";
import type { SkillDTO } from "@/features/knowledge";

/** Feature-owned view model for the agents console (moved out of the app page-contracts aggregate in WP4 slice 4c). */
export interface AgentConsoleWorkspaceProps {
  agents: AgentRosterDTO[];
  departments: DepartmentDTO[];
  models: ModelDTO[];
  skills: SkillDTO[];
  connections: Record<Provider, boolean>;
  requestOptions: RequestOptionsDTO;
  projectPolicy: ProjectPolicyDTO;
  dressCode: DressCodeDTO | null;
}
