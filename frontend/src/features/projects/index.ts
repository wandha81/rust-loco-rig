export { nameOfAgent } from "./application/activity";
export {
  ACTING_ROLES, ACTING_ROLE_COOKIE, ACTING_ROLE_DESCRIPTION, ACTING_ROLE_LABEL, DEFAULT_ACTING_ROLE,
  DEFAULT_MAX_PROJECTS_PER_STAFF, MAX_PROJECTS_PER_STAFF, MIN_PROJECTS_PER_STAFF,
  PROJECT_KINDS, PROJECT_KIND_HINT, PROJECT_KIND_LABEL, actingBotFor, canAssignStaff, canManageProject,
  canPullVerification, canRequestStatusUpdate, canUpdateProjectStatus, compareProjects, isActingRole, isProjectKind,
  normalizeProjectPolicy, projectLoadByAgent, rankName, staffableAgents, statusRequestTargets, validateMaxProjectsPerStaff,
  type ActingRole, type ProjectKind, type ProjectPolicyDTO, type ProjectRuleCheck,
} from "./domain/project-policy";
export {
  CTO_PRIORITY_MAX, MAX_PRIORITY_LEVEL, MIN_PRIORITY_LEVEL, PRIORITY_LEVELS, clampPriorityLevel, isPriorityLevel,
  priorityLabelForLevel, priorityLevelFromLabel, priorityLevelLabel, type Priority,
} from "@/shared/priority";

export type { CreateProjectInput } from "./domain/creation";
export type {
  RimoraProjectArchiveInput, RimoraProjectCreateInput, RimoraProjectCreateResult,
  RimoraProjectMemberInput, RimoraProjectUpdateInput, StatusRequestInput,
} from "./domain/rimora-project-types";
export type {
  PhaseUpdateInput, ProjectGetInput, ProjectsListInput, TaskCreateInput, TaskUpdateInput,
  TasksListInput, ToolProjectDTO, ToolTaskDTO,
} from "./infrastructure/database-types";

export { assignProjectMember, removeProjectMember } from "./application/membership";

export { setProjectPhaseStatus } from "./application/phase-status";
export { generateProjectPhaseReports } from "./application/phase-reports";
export type { PhaseReportDeps } from "./application/phase-reports";
export { pullVerificationEvidence } from "./application/verification-pull";
export type { VerificationPullDeps } from "./application/verification-pull";
export { requestProjectStatusUpdate } from "./application/status-request";
export type { StatusRequestDTO } from "./application/status-request";
export { resolveProjectStatusRequest } from "./application/status-request-resolution";
export { updateTaskStatus } from "./application/task-status";
export type { TaskStatusDeps } from "./application/task-status";
export { recordManualSprint } from "./application/sprint-record";
export type { ManualSprintRecordDeps, RecordedSprint } from "./application/sprint-record";
export { TASK_STATUS_LABEL } from "./domain/project-dto";
export type {
  Health,
  PhaseReportDTO,
  ProjectAction,
  ProjectActivityDTO,
  ProjectDTO,
  ProjectPhaseDTO,
  ProjectStatusRequestDTO,
  ReportKind,
  ScrumNoteDTO,
  SprintDTO,
  SprintSnapshotDTO,
  StatusRequestState,
  TaskDTO,
} from "./domain/project-dto";

export {
  computeExpected, computeHealth, computeProgress, daysUntil, dueLabel, fmtDay, parseDay, todayUtc,
  HEALTH_TEXT,
} from "./domain/project";
export {
  SPRINT_DAYS, burndownPoints, currentSprintNumber, sprintDayOf, sprintHistory, sprintWindowFor,
} from "./domain/sprint";
export {
  PROJECT_CREATE_FIELDS, managementStyleFromChat, missingFieldLabels, missingProjectCreateFields,
  normalizeProjectCreateQuery, projectCreateRequiredFields, projectKindFromChat, resolveLeadByName,
} from "./domain/creation";

// Interim re-export: the implementation lives in lib/sdlc until the sdlc slice homes it.
export { phaseStatusSummary } from "@/shared/sdlc";
export {
  MANAGEMENT_STYLE_LIST, MANAGEMENT_STYLE_META, stageForPhase, stagesCoverAllPhases, styleMeta,
  type ManagementStyleMeta, type StyleStage, type StyleVisualization,
} from "./domain/management-style";
export {
  exampleBoardProject, projectsWithStyle, styleOfProject, styleRollup,
  type BoardPhaseRef, type BoardProject, type BoardTask, type StyleRollup,
} from "./domain/management";
export { buildGantt, type GanttMilestone, type GanttModel, type GanttPhaseBar, type GanttRow } from "./domain/gantt";
export { buildScrum, type ScrumModel, type ScrumSprintRow } from "./domain/scrum-board";
export {
  KANBAN_COLUMN_LABEL, KANBAN_STATUSES, buildKanban,
  type KanbanCard, type KanbanColumn, type KanbanModel,
} from "./domain/kanban";
