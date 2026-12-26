import type { PhaseStatus, SdlcPhaseKey } from "@/shared/sdlc";
import type { TaskStatus } from "@/shared/model";

interface Pagination {
  limit: number;
  offset: number;
}
export interface ProjectsListInput extends Pagination {
  status: "active" | "archived" | "all";
}
export interface ProjectGetInput {
  id: number;
}
export interface TasksListInput extends Pagination {
  projectId: number;
  status?: TaskStatus;
}
export interface TaskCreateInput {
  projectId: number;
  title: string;
  points: number;
  assigneeId: number | null;
}
export interface TaskUpdateInput {
  id: number;
  patch: {
    title?: string;
    status?: TaskStatus;
    points?: number;
    assigneeId?: number | null;
  };
}
export interface PhaseUpdateInput {
  projectId: number;
  phase: SdlcPhaseKey;
  status: PhaseStatus;
}
export interface ToolProjectDTO {
  id: number;
  code: string;
  name: string;
  summary: string;
  leadId: number | null;
  startDate: string;
  dueDate: string;
  priorityLevel: number;
  kind: string;
  managementStyle: string;
  archivedAt: string | null;
}
export interface ToolTaskDTO {
  id: number;
  projectId: number;
  assigneeId: number | null;
  title: string;
  status: TaskStatus;
  points: number;
  updatedAt: string;
}
