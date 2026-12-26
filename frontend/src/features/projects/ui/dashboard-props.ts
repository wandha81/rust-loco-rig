import type { ModelDTO, Provider } from "@/shared/model";
import type { ProjectPolicyDTO } from "../domain/project-policy";
import type { RequestOptionsDTO } from "@/features/agents";
import type { AgentRosterDTO } from "@/features/agents";
import type { ProjectDTO } from "../domain/project-dto";

/** Feature-owned view model for the project dashboard (moved out of the app page-contracts aggregate in WP4 slice 4c). */
export interface DashboardWorkspaceProps {
  projects: ProjectDTO[];
  agents: AgentRosterDTO[];
  models: ModelDTO[];
  connections: Record<Provider, boolean>;
  projectPolicy: Pick<ProjectPolicyDTO, "maxProjectsPerStaff">;
  requestOptions: Pick<RequestOptionsDTO, "keySlots">;
  enterpriseMode: "demo" | "clean";
}
