/** Project, task and sprint DTOs (moved from the lib/types hub in WP4 slice 4g). */
import type { Priority } from "@/shared/priority";
import type { TaskStatus } from "@/shared/model";
import type { ManagementStyleKey } from "@/shared/management-style";
import type { ScrumEntry } from "@/shared/scrum";
import type { PhaseStatus, SdlcPhaseKey } from "@/shared/sdlc";
import type { ProjectKind } from "./project-policy";

export type Health = "on_track" | "at_risk" | "off_track" | "done";
/** The CTO asks IT Management for a status refresh; the request is stored so nothing is lost. */
export type StatusRequestState = "open" | "done" | "cancelled";
export type ReportKind = "review" | "report";
export type ProjectAction =
  | "created"
  | "archived"
  | "restored"
  | "phase_status"
  | "member_added"
  | "member_removed"
  | "style"
  | "report"
  | "status_request"
  | "status_request_resolved";
export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  review: "In review",
  blocked: "Blocked",
  done: "Done",
};
export interface TaskDTO {
  id: number;
  projectId: number;
  assigneeId: number | null;
  title: string;
  status: TaskStatus;
  points: number;
  updatedAt: string;
}

/** One recorded point on a sprint burndown. */
export interface SprintSnapshotDTO {
  id: number;
  capturedAt: string;
  remainingPoints: number;
  donePoints: number;
  source: "standup" | "manual";
}

/** One recorded two-week sprint, with its burndown snapshots. */
export interface SprintDTO {
  id: number;
  sprintNumber: number;
  startDate: string;
  endDate: string;
  committedPoints: number;
  completedPoints: number;
  status: "active" | "closed";
  snapshots: SprintSnapshotDTO[];
}
export interface ScrumNoteDTO {
  id: number;
  projectId: number;
  heldAt: string;
  summary: string;
  entries: ScrumEntry[];
  source: "model" | "local";
  sourceLabel: string;
}

/** One generated review or report for an SDLC phase. Rows are kept as history. */
export interface PhaseReportDTO {
  id: number;
  projectId: number;
  phase: SdlcPhaseKey;
  kind: ReportKind;
  summary: string;
  body: string;
  source: "model" | "local";
  sourceLabel: string;
  authorId: number | null;
  createdAt: string;
}

/** One of the seven SDLC phases of a project, with its reviews and reports. */
export interface ProjectPhaseDTO {
  phase: SdlcPhaseKey;
  position: number;
  name: string;
  status: PhaseStatus;
  ownerId: number | null;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
  /** Newest first. The UI shows the latest of each kind and counts the history. */
  reports: PhaseReportDTO[];
}

/** A CTO request that IT Management update a project's SDLC status. */
export interface ProjectStatusRequestDTO {
  id: number;
  projectId: number;
  note: string;
  status: StatusRequestState;
  requestedById: number | null;
  requestedByName: string;
  targetId: number | null;
  targetName: string;
  createdAt: string;
  resolvedAt: string | null;
  resolvedByName: string;
}

/** One entry in the project's audit trail. */
export interface ProjectActivityDTO {
  id: number;
  projectId: number;
  action: ProjectAction;
  detail: string;
  actorId: number | null;
  actorName: string;
  createdAt: string;
}

export interface ProjectDTO {
  id: number;
  code: string;
  name: string;
  summary: string;
  leadId: number | null;
  startDate: string;
  dueDate: string;
  daysLeft: number;
  standupMin: number;
  /** Display label derived from `priorityLevel`. */
  priority: Priority;
  /** Numeric priority, 1 (most critical) to 5 (backlog). */
  priorityLevel: number;
  kind: ProjectKind;
  /** How delivery is run: PRINCE2, waterfall, Scrum, hybrid or Kanban. Phases stay the same. */
  managementStyle: ManagementStyleKey;
  /** /workflow definition at creation (null if deleted/predates field); runs snapshot it. */
  delegationWorkflowId: number | null;
  /** Lifecycle delivery route chosen at creation; durable on the project row (WP2). */
  deliveryMode: "NEW" | "ENHANCEMENT" | "BUG_FIX";
  /** Set when the project was removed from the board; the record and its history stay. */
  archivedAt: string | null;
  memberIds: number[];
  tasks: TaskDTO[];
  /** Share of story points delivered, 0–100. */
  progress: number;
  /** Where progress should be today if work were spread evenly, 0–100. */
  expected: number;
  health: Health;
  lastScrum: ScrumNoteDTO | null;
  /** All seven SDLC phases, in order. */
  phases: ProjectPhaseDTO[];
  /** Share of the seven phases that are complete, 0–100. */
  phaseProgress: number;
  /** The phase being worked on now, or null when all seven are complete. */
  currentPhase: SdlcPhaseKey | null;
  /** Status requests, newest first. */
  statusRequests: ProjectStatusRequestDTO[];
  /** Audit trail, newest first. */
  activity: ProjectActivityDTO[];
  /** Recorded sprints, oldest first, with their burndown snapshots. */
  sprints: SprintDTO[];
}
