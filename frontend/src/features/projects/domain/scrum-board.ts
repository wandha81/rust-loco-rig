/** Scrum board model: the current sprint window, carry-over and burndown. Extracted from `lib/management.ts` (WP6 slice 6k). */

import { SPRINT_DAYS } from "./sprint";
import type { TaskStatus } from "@/shared/model";
import { parseDay } from "./project";
import { todayUtc } from "./project";
import { burndownPoints } from "./sprint";
import { currentSprintNumber } from "./sprint";
import { sprintDayOf } from "./sprint";
import { sprintWindowFor } from "./sprint";
import { DAY, clamp, type BoardProject, type BoardTask } from "./management";

export interface ScrumSprintRow {
  sprintNumber: number;
  startDate: string;
  endDate: string;
  committedPoints: number;
  completedPoints: number;
  status: "active" | "closed";
  /** Delivered minus committed; negative means the sprint over-committed. */
  delta: number;
  percent: number;
}

export interface ScrumModel {
  sprintNumber: number;
  sprintStart: string;
  sprintEnd: string;
  sprintDay: number;
  sprintDaysLeft: number;
  committedPoints: number;
  donePoints: number;
  remainingPoints: number;
  percentDone: number;
  ideal: { day: number; remaining: number }[];
  /** Recorded burndown points for the live sprint, oldest first. */
  actual: { day: number; remaining: number }[];
  /** Average delivered points across closed sprints; null until one sprint has closed. */
  velocity: number | null;
  /** Whether the sprint shown comes from `project_sprints` or only from the calendar. */
  recorded: boolean;
  history: ScrumSprintRow[];
  counts: Record<TaskStatus, number>;
  backlog: BoardTask[];
  blocked: BoardTask[];
  inReview: BoardTask[];
  doneThisSprint: BoardTask[];
}

/**
 * The sprint the project is in, read from its recorded sprints.
 *
 * Velocity and burndown are no longer derived: velocity is the average of the closed
 * `project_sprints` rows, and the burndown line plots the `project_sprint_snapshots`
 * recorded by stand-ups. When a project has no recorded sprint yet the calendar window
 * still yields a sprint number, but `recorded` is false and the panel says so instead of
 * inventing a velocity.
 */
export function buildScrum(project: BoardProject, today = todayUtc()): ScrumModel {
  const sprints = [...(project.sprints ?? [])].sort((a, b) => a.sprintNumber - b.sprintNumber);
  const expectedNumber = currentSprintNumber(project.startDate, today);
  const active =
    [...sprints].reverse().find((sprint) => sprint.status === "active") ??
    sprints.find((sprint) => sprint.sprintNumber === expectedNumber) ??
    null;
  const window = active ? { startDate: active.startDate, endDate: active.endDate } : sprintWindowFor(project.startDate, expectedNumber);
  const sprintNumber = active?.sprintNumber ?? expectedNumber;
  const sprintStart = parseDay(window.startDate);
  const sprintEnd = parseDay(window.endDate);
  const sprintDay = sprintDayOf({ startDate: window.startDate }, today);
  const sprintDaysLeft = clamp(Math.round((sprintEnd - today) / DAY), 0, SPRINT_DAYS);

  const boardCommitted = project.tasks.reduce((sum, task) => sum + task.points, 0);
  const donePoints = project.tasks.reduce((sum, task) => sum + (task.status === "done" ? task.points : 0), 0);
  const committedPoints = active?.committedPoints || boardCommitted;
  const remainingPoints = Math.max(0, committedPoints - donePoints);
  const percentDone = committedPoints ? Math.round((donePoints / committedPoints) * 100) : 0;

  const ideal = Array.from({ length: SPRINT_DAYS + 1 }, (_, day) => ({
    day,
    remaining: Math.round(committedPoints * (1 - day / SPRINT_DAYS)),
  }));

  const actual = active
    ? burndownPoints({
        id: 0,
        sprintNumber: active.sprintNumber,
        startDate: active.startDate,
        endDate: active.endDate,
        committedPoints: active.committedPoints,
        completedPoints: active.completedPoints,
        status: active.status,
        snapshots: active.snapshots.map((snapshot, index) => ({
          id: index,
          capturedAt: snapshot.capturedAt,
          remainingPoints: snapshot.remainingPoints,
          donePoints: snapshot.donePoints,
          source: snapshot.source === "manual" ? "manual" : "standup",
        })),
      }).map((point) => ({ day: point.day, remaining: point.remaining }))
    : [];

  const closed = sprints.filter((sprint) => sprint.status === "closed");
  const velocity = closed.length
    ? Math.round((closed.reduce((sum, sprint) => sum + sprint.completedPoints, 0) / closed.length) * 10) / 10
    : null;

  const history: ScrumSprintRow[] = sprints.map((sprint) => ({
    sprintNumber: sprint.sprintNumber,
    startDate: sprint.startDate,
    endDate: sprint.endDate,
    committedPoints: sprint.committedPoints,
    completedPoints: sprint.completedPoints,
    status: sprint.status,
    delta: sprint.completedPoints - sprint.committedPoints,
    percent: sprint.committedPoints ? Math.round((sprint.completedPoints / sprint.committedPoints) * 100) : 0,
  }));

  const counts = { todo: 0, in_progress: 0, review: 0, blocked: 0, done: 0 } as Record<TaskStatus, number>;
  for (const task of project.tasks) counts[task.status] += 1;

  const rank = (status: TaskStatus) => ["in_progress", "review", "blocked", "todo", "done"].indexOf(status);
  const backlog = project.tasks
    .filter((task) => task.status !== "done")
    .sort((a, b) => rank(a.status) - rank(b.status) || b.points - a.points);

  return {
    sprintNumber,
    sprintStart: new Date(sprintStart).toISOString().slice(0, 10),
    sprintEnd: new Date(sprintEnd).toISOString().slice(0, 10),
    sprintDay,
    sprintDaysLeft,
    committedPoints,
    donePoints,
    remainingPoints,
    percentDone,
    ideal,
    actual,
    velocity,
    recorded: Boolean(active),
    history,
    counts,
    backlog,
    blocked: project.tasks.filter((task) => task.status === "blocked"),
    inReview: project.tasks.filter((task) => task.status === "review"),
    doneThisSprint: project.tasks.filter((task) => task.status === "done").slice(-5),
  };
}

/* ---------- Kanban / lean ---------- */

