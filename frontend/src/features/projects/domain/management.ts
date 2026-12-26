/**
 * Management-board shared types and portfolio rollups: the board-project
 * shape every board reads, the per-style rollup, and the example fixture.
 * Extracted from `lib/management.ts` (WP6 slice 6k); board builders live in
 * `gantt.ts` / `scrum-board.ts` / `kanban.ts` beside it.
 */

import { SPRINT_DAYS } from "./sprint";
import { MANAGEMENT_STYLES } from "@/shared/management-style";
import type { ManagementStyleKey } from "@/shared/management-style";
import { SDLC_PHASES } from "@/shared/sdlc";
import type { PhaseStatus } from "@/shared/sdlc";
import type { SdlcPhaseKey } from "@/shared/sdlc";
import type { TaskStatus } from "@/shared/model";
import type { Health } from "./project-dto";
import { parseDay } from "./project";
import { todayUtc } from "./project";
import { currentSprintNumber } from "./sprint";
import { sprintDayOf } from "./sprint";
import { sprintWindowFor } from "./sprint";
import { styleMeta } from "./management-style";

export const DAY = 86_400_000;
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The only task fields the boards need. */
export interface BoardTask {
  id: number;
  title: string;
  status: TaskStatus;
  points: number;
  assigneeId: number | null;
}

/** The only phase fields the boards need. */
export interface BoardPhaseRef {
  phase: SdlcPhaseKey;
  status: PhaseStatus;
}

/**
 * The minimum a visualisation needs. `ProjectDTO` satisfies it structurally, and the
 * style examples below build a synthetic one so every style always has a worked example.
 */
export interface BoardProject {
  id: number;
  code: string;
  name: string;
  summary: string;
  startDate: string;
  dueDate: string;
  phases: BoardPhaseRef[];
  tasks: BoardTask[];
  progress: number;
  health?: Health;
  daysLeft?: number;
  leadId?: number | null;
  /**
   * Recorded sprints. `ProjectDTO` satisfies this structurally; the style examples omit it,
   * which is why the Scrum panel falls back to the calendar window when the list is empty.
   */
  sprints?: {
    sprintNumber: number;
    startDate: string;
    endDate: string;
    committedPoints: number;
    completedPoints: number;
    status: "active" | "closed";
    snapshots: { capturedAt: string; remainingPoints: number; donePoints: number; source: string }[];
  }[];
}

/* ---------- Gantt ---------- */

/* ---------- portfolio helpers ---------- */

export interface StyleRollup {
  style: ManagementStyleKey;
  count: number;
  progresses: number[];
  averageProgress: number;
  offTrack: number;
  blocked: number;
  taskCount: number;
}

export function styleRollup(projects: BoardProject[]): StyleRollup[] {
  return MANAGEMENT_STYLES.map((style) => {
    const list = projects.filter((project) => styleOfProject(project) === style);
    const progresses = list.map((project) => project.progress);
    return {
      style,
      count: list.length,
      progresses,
      averageProgress: list.length ? Math.round(progresses.reduce((sum, value) => sum + value, 0) / list.length) : 0,
      offTrack: list.filter((project) => project.health === "off_track").length,
      blocked: list.reduce((sum, project) => sum + project.tasks.filter((task) => task.status === "blocked").length, 0),
      taskCount: list.reduce((sum, project) => sum + project.tasks.length, 0),
    };
  });
}

/** Which style an active project reads as, defaulting to waterfall for legacy rows. */
export const styleOfProject = (project: BoardProject & { managementStyle?: ManagementStyleKey }): ManagementStyleKey =>
  project.managementStyle && MANAGEMENT_STYLES.includes(project.managementStyle) ? project.managementStyle : "waterfall";

/** Narrows a project list to the ones using a style. */
export const projectsWithStyle = <T extends BoardProject & { managementStyle?: ManagementStyleKey }>(
  projects: T[],
  style: ManagementStyleKey,
): T[] => projects.filter((project) => styleOfProject(project) === style);

/* ---------- worked examples, one per style ---------- */

const exampleTasks = (style: ManagementStyleKey): BoardTask[] => {
  const common: [string, TaskStatus, number][] = [
    ["Confirm the business case and funding", "done", 3],
    ["Baseline the requirements", "done", 5],
    ["Agree the target design", "in_progress", 5],
    ["Build the first increment", "in_progress", 8],
    ["Verify against the acceptance criteria", "review", 3],
    ["Prepare the release runbook", "todo", 2],
    ["Resolve the open integration constraint", "blocked", 5],
  ];
  const byStyle: Partial<Record<ManagementStyleKey, [string, TaskStatus, number][]>> = {
    prince2: [
      ["Draft the project mandate", "done", 3],
      ["Baseline the PID and stage plan", "done", 5],
      ["Design authority review", "review", 3],
      ["Accept work package 1", "in_progress", 8],
      ["Stage-end assessment", "todo", 3],
      ["Raise an exception report", "blocked", 5],
    ],
    agile: [
      ["Refine the top of the backlog", "done", 3],
      ["Sprint 1 increment", "done", 8],
      ["Sprint 2 increment", "in_progress", 8],
      ["Demo script for the review", "review", 2],
      ["Pay down the flaky test suite", "blocked", 5],
      ["Prepare the next sprint plan", "todo", 3],
    ],
    hybrid: [
      ["Business case gate", "done", 3],
      ["Requirements baseline sign-off", "done", 5],
      ["Design authority approval", "review", 5],
      ["Sprint 3 build", "in_progress", 8],
      ["UAT script and sign-off pack", "todo", 3],
      ["Compliance evidence gap", "blocked", 5],
    ],
    kanban: [
      ["Triage new intake items", "done", 2],
      ["Analysis queue item", "done", 3],
      ["Design flow item", "in_progress", 5],
      ["Build flow item", "in_progress", 5],
      ["Verify flow item", "review", 3],
      ["Release flow item", "todo", 2],
      ["Waiting on a vendor response", "blocked", 3],
    ],
    waterfall: common,
  };
  return (byStyle[style] ?? common).map(([title, status, points], index) => ({
    id: -100 - index,
    title,
    status,
    points,
    assigneeId: null,
  }));
};

/** A synthetic project so every style can be shown working even before it is used. */
export function exampleBoardProject(style: ManagementStyleKey, today = todayUtc()): BoardProject {
  const meta = styleMeta(style);
  const startDate = new Date(today - 30 * DAY).toISOString().slice(0, 10);
  const dueDate = new Date(today + 32 * DAY).toISOString().slice(0, 10);
  const statuses: PhaseStatus[] = ["completed", "completed", "in_progress", "pending", "pending", "pending", "pending"];
  const phases = SDLC_PHASES.map((phase, index) => ({ phase: phase.key, status: statuses[index] }));
  const tasks = exampleTasks(style);
  const total = tasks.reduce((sum, task) => sum + task.points, 0);
  const done = tasks.reduce((sum, task) => sum + (task.status === "done" ? task.points : 0), 0);
  // A worked example carries a short recorded sprint history, so the Scrum example shows
  // the same table a real project does instead of an empty state.
  const current = currentSprintNumber(startDate, today);
  const exampleSprints = Array.from({ length: current }, (_, index) => {
    const number = index + 1;
    const window = sprintWindowFor(startDate, number);
    const committed = total;
    const completed = Math.min(done, Math.round((done * number) / current));
    const days = number === current ? sprintDayOf(window, today) : SPRINT_DAYS;
    return {
      sprintNumber: number,
      startDate: window.startDate,
      endDate: window.endDate,
      committedPoints: committed,
      completedPoints: completed,
      status: number === current ? ("active" as const) : ("closed" as const),
      snapshots: Array.from({ length: days }, (_, day) => ({
        capturedAt: new Date(parseDay(window.startDate) + day * DAY + 9 * 3_600_000).toISOString(),
        remainingPoints: Math.max(0, committed - Math.round((completed * (day + 1)) / Math.max(1, days))),
        donePoints: Math.min(committed, Math.round((completed * (day + 1)) / Math.max(1, days))),
        source: "manual",
      })),
    };
  });
  return {
    id: -1,
    code: "EXA",
    name: `${meta.short} example — ${meta.example.name}`,
    summary: meta.example.summary,
    startDate,
    dueDate,
    phases,
    tasks,
    progress: total ? Math.round((done / total) * 100) : 0,
    health: "on_track",
    daysLeft: 32,
    leadId: null,
    sprints: exampleSprints,
  };
}
