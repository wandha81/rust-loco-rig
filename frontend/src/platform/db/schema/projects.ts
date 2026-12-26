import { sql } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  primaryKey,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import type { ScrumEntry } from "@/shared/db-schema-types";
import { autoIncrementId, currentTimestampMs } from "./common";
import { agents } from "./agents";
import { workflowDefinitions } from "./workflows";

export const projects = sqliteTable("projects", {
  id: autoIncrementId(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  summary: text("summary").notNull().default(""),
  leadId: integer("lead_id").references(() => agents.id, { onDelete: "set null" }),
  startDate: text("start_date").notNull(),
  dueDate: text("due_date").notNull(),
  standupMin: integer("standup_min").notNull().default(570),
  // Display label derived from `priorityLevel`: high (1–2), medium (3), low (4–5).
  priority: text("priority").notNull().default("medium"), // high | medium | low
  // Numeric priority on a 1–5 scale. 1 is the most critical; levels 1–2 are CTO territory.
  priorityLevel: integer("priority_level").notNull().default(3),
  // feature | bugfix — a bug fix or patch project may always be opened by management.
  kind: text("kind").notNull().default("feature"),
  // Delivery style: prince2 | waterfall | agile | hybrid | kanban. The seven SDLC phases
  // stay shared; the style groups them into stages and picks the management visualisation.
  // Nullable so rows created before styles existed keep rendering (reads default to waterfall).
  managementStyle: text("management_style"),
  // The /workflow definition picked in the new-project form. The delegation run snapshots its
  // graph; this column keeps the choice viewable on the project page even when durable
  // delegation is disabled. Nullable for rows created before the field existed (reads fall
  // back to the SDLC default workflow).
  delegationWorkflowId: integer("delegation_workflow_id").references(() => workflowDefinitions.id, { onDelete: "set null" }),
  // Lifecycle delivery route chosen explicitly at creation (WP2 decision: durable project
  // state, not queue-only data). The delegation run snapshots the same value; this column is
  // the source of truth when queueing is disabled or fails at creation.
  deliveryMode: text("delivery_mode").$type<"NEW" | "ENHANCEMENT" | "BUG_FIX">().notNull().default("NEW"),
  // Removing a project archives it, so tasks, phases, reviews, reports and requests stay on record.
  archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
}, (t) => [
  // Normalized active-code uniqueness: archived projects may reuse a code, live ones may not
  // (case-insensitive). The database enforces this; application prechecks are advisory only
  // and must translate violations back into the duplicate-code refusal.
  uniqueIndex("projects_active_code_idx").on(sql`upper(${t.code})`).where(sql`${t.archivedAt} IS NULL`),
]);

export const projectMembers = sqliteTable(
  "project_members",
  {
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    agentId: integer("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.agentId] })],
);

export const tasks = sqliteTable(
  "tasks",
  {
    id: autoIncrementId(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    assigneeId: integer("assignee_id").references(() => agents.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    status: text("status").notNull().default("todo"), // todo | in_progress | review | blocked | done
    points: integer("points").notNull().default(3),
    updatedAt: currentTimestampMs("updated_at"),
  },
  (t) => [index("tasks_project_idx").on(t.projectId)],
);

export const scrumNotes = sqliteTable(
  "scrum_notes",
  {
    id: autoIncrementId(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    heldAt: currentTimestampMs("held_at"),
    summary: text("summary").notNull(),
    /** The project lead's name when the stand-up was held; the log credits the lead. */
    leadName: text("lead_name").notNull().default(""),
    entries: text("entries", { mode: "json" }).$type<ScrumEntry[]>().notNull().default([]),
    source: text("source").notNull().default("local"), // model | local
    sourceLabel: text("source_label").notNull().default(""),
  },
  (t) => [index("scrum_project_idx").on(t.projectId)],
);

/**
 * One two-week sprint of a project. Rows are recorded by the workspace (a stand-up run
 * opens or updates the current sprint), which is what makes velocity and burndown real
 * history instead of a date-derived guess. `status` is `active` for the sprint in flight.
 */
export const projectSprints = sqliteTable(
  "project_sprints",
  {
    id: autoIncrementId(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    sprintNumber: integer("sprint_number").notNull(),
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    committedPoints: integer("committed_points").notNull().default(0),
    completedPoints: integer("completed_points").notNull().default(0),
    /** active | closed */
    status: text("status").notNull().default("active"),
    createdAt: currentTimestampMs("created_at"),
    updatedAt: currentTimestampMs("updated_at"),
  },
  (t) => [uniqueIndex("project_sprints_project_number_idx").on(t.projectId, t.sprintNumber)],
);

/** A dated point on a sprint's burndown. Recorded once per day per sprint by a stand-up. */
export const projectSprintSnapshots = sqliteTable(
  "project_sprint_snapshots",
  {
    id: autoIncrementId(),
    sprintId: integer("sprint_id")
      .notNull()
      .references(() => projectSprints.id, { onDelete: "cascade" }),
    capturedAt: currentTimestampMs("captured_at"),
    remainingPoints: integer("remaining_points").notNull().default(0),
    donePoints: integer("done_points").notNull().default(0),
    /** standup | manual */
    source: text("source").notNull().default("standup"),
  },
  (t) => [index("project_sprint_snapshots_sprint_idx").on(t.sprintId, t.capturedAt)],
);

/**
 * The SDLC lifecycle of a project: the seven IBM phases, one row per phase.
 * A project is expected to carry all seven rows; `src/db/seed.ts` backfills any
 * project created before the lifecycle existed, so a project never renders a partial plan.
 */
export const projectPhases = sqliteTable(
  "project_phases",
  {
    id: autoIncrementId(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** planning | analysis | design | coding | testing | deployment | maintenance */
    phase: text("phase").notNull(),
    /** 1–7, the place of the phase in the SDLC. */
    position: integer("position").notNull().default(1),
    /** pending | in_progress | review | completed */
    status: text("status").notNull().default("pending"),
    /** The bot accountable for the phase; defaults to the project lead. */
    ownerId: integer("owner_id").references(() => agents.id, { onDelete: "set null" }),
    startedAt: integer("started_at", { mode: "timestamp_ms" }),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
    updatedAt: currentTimestampMs("updated_at"),
  },
  (t) => [uniqueIndex("project_phases_project_phase_idx").on(t.projectId, t.phase)],
);

/** Reviews and reports generated for one SDLC phase. Kept as history, newest first. */
export const projectReports = sqliteTable(
  "project_reports",
  {
    id: autoIncrementId(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    phase: text("phase").notNull(),
    /** review | report */
    kind: text("kind").notNull(),
    summary: text("summary").notNull().default(""),
    body: text("body").notNull().default(""),
    source: text("source").notNull().default("local"), // model | local
    sourceLabel: text("source_label").notNull().default(""),
    /** Bot that asked for the review/report. */
    authorId: integer("author_id").references(() => agents.id, { onDelete: "set null" }),
    createdAt: currentTimestampMs("created_at"),
  },
  (t) => [index("project_reports_project_idx").on(t.projectId, t.phase)],
);

/** A CTO request that IT Management (Manager and above) refresh a project's SDLC status. */
export const projectStatusRequests = sqliteTable(
  "project_status_requests",
  {
    id: autoIncrementId(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    requestedById: integer("requested_by_id").references(() => agents.id, { onDelete: "set null" }),
    requestedByName: text("requested_by_name").notNull().default(""),
    /** The Manager-or-above bot asked to act. */
    targetId: integer("target_id").references(() => agents.id, { onDelete: "set null" }),
    targetName: text("target_name").notNull().default(""),
    note: text("note").notNull().default(""),
    /** open | done | cancelled */
    status: text("status").notNull().default("open"),
    createdAt: currentTimestampMs("created_at"),
    resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
    resolvedById: integer("resolved_by_id").references(() => agents.id, { onDelete: "set null" }),
    resolvedByName: text("resolved_by_name").notNull().default(""),
  },
  (t) => [index("project_status_requests_project_idx").on(t.projectId)],
);

/** Append-only record of everything that happens to a project, so decisions stay auditable. */
export const projectActivity = sqliteTable(
  "project_activity",
  {
    id: autoIncrementId(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    actorId: integer("actor_id").references(() => agents.id, { onDelete: "set null" }),
    /**
     * The actor's name at write time. `actor_id` is nulled when a bot is deleted, so the
     * snapshot is what keeps the recorded name readable afterwards. Empty on rows written
     * before the column existed; the audit log then resolves the name from the roster.
     */
    actorName: text("actor_name").notNull().default(""),
    /** created | archived | phase_status | member_added | member_removed | report | status_request | status_request_resolved | restored */
    action: text("action").notNull(),
    detail: text("detail").notNull().default(""),
    createdAt: currentTimestampMs("created_at"),
  },
  (t) => [index("project_activity_project_idx").on(t.projectId)],
);
