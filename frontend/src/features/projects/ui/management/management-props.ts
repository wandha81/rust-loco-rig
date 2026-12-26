import type { ProjectPolicyDTO } from "../../domain/project-policy";
import type { AgentRosterDTO } from "@/features/agents";
import type { ProjectDTO } from "../../domain/project-dto";

/** Feature-owned view model for the management dashboard (moved out of the app page-contracts aggregate in WP4 slice 4c). */
export interface ManagementWorkspaceProps {
  projects: ProjectDTO[];
  agents: AgentRosterDTO[];
  projectPolicy: Pick<ProjectPolicyDTO, "maxProjectsPerStaff">;
}
