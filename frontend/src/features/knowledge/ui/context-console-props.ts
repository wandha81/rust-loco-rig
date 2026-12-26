import type { DepartmentDTO } from "@/features/workspace";
import type { AgentRosterDTO } from "@/features/agents";
import type { ProjectDTO } from "@/features/projects";
import type { ContextDocumentDTO, SharedContextDTO } from "../domain/knowledge-dto";

/** Feature-owned view model for the contexts console (moved out of the app page-contracts aggregate in WP4 slice 4b). */
export interface ContextConsoleWorkspaceProps {
  contexts: ContextDocumentDTO[];
  projects: ProjectDTO[];
  agents: AgentRosterDTO[];
  departments: DepartmentDTO[];
  sharedContext: SharedContextDTO;
}
