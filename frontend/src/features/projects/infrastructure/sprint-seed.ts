import {
  projectSprintSnapshots,
  projectSprints,
  projects,
  tasks,
} from "@/platform/db/schema/index";
import { db } from "@/platform/db/client";
import { todayUtc } from "../domain/project";
import { currentSprintNumber, SPRINT_DAYS, sprintDayOf, sprintWindowFor } from "../domain/sprint";
import { DAY, isCleanEnterpriseMode } from "@/platform/db/seed/core";

let sprints: Promise<void> | null = null;

/**
 * Gives projects created before sprint recording existed a plausible sprint history, so
 * the Scrum table has a record to show instead of a derived guess. Idempotent per project:
 * a project that already has sprint rows is left alone.
 */
export async function ensureSprintHistory(): Promise<void> {
  if (await isCleanEnterpriseMode()) return;
  if (!sprints) {
    sprints = backfillSprints().catch((err) => {
      sprints = null;
      throw err;
    });
  }
  return sprints;
}

async function backfillSprints(): Promise<void> {
  const [projectRows, taskRows, sprintRows] = await Promise.all([
    db.select().from(projects),
    db.select({ projectId: tasks.projectId, status: tasks.status, points: tasks.points }).from(tasks),
    db.select({ projectId: projectSprints.projectId }).from(projectSprints),
  ]);
  const recorded = new Set(sprintRows.map((row) => row.projectId));
  const today = todayUtc();

  for (const project of projectRows) {
    if (recorded.has(project.id)) continue;
    const projectTasks = taskRows.filter((row) => row.projectId === project.id);
    const committed = projectTasks.reduce((sum, row) => sum + row.points, 0);
    if (!committed) continue;
    const done = projectTasks.filter((row) => row.status === "done").reduce((sum, row) => sum + row.points, 0);
    const current = currentSprintNumber(project.startDate);

    const snapshotValues = (sprintId: number, startDate: string, points: number, days: number[], completedAt: (day: number) => number) =>
      days.map((day) => {
        const at = Date.parse(`${startDate}T00:00:00Z`) + (day - 1) * DAY + 9 * 3_600_000;
        const remaining = Math.max(0, points - completedAt(day));
        return { sprintId, capturedAt: new Date(at), remainingPoints: remaining, donePoints: points - remaining, source: "manual" as const };
      });

    for (let number = Math.max(1, current - 3); number < current; number += 1) {
      const window = sprintWindowFor(project.startDate, number);
      const completed = Math.min(done, Math.round((done * number) / current));
      const [row] = await db
        .insert(projectSprints)
        .values({
          projectId: project.id,
          sprintNumber: number,
          startDate: window.startDate,
          endDate: window.endDate,
          committedPoints: committed,
          completedPoints: completed,
          status: "closed",
        })
        .returning({ id: projectSprints.id });
      const days = [1, 5, 10, SPRINT_DAYS];
      await db.insert(projectSprintSnapshots).values(snapshotValues(row.id, window.startDate, committed, days, (day) => Math.round((completed * day) / SPRINT_DAYS)));
    }

    const window = sprintWindowFor(project.startDate, current);
    const [active] = await db
      .insert(projectSprints)
      .values({
        projectId: project.id,
        sprintNumber: current,
        startDate: window.startDate,
        endDate: window.endDate,
        committedPoints: committed,
        completedPoints: done,
        status: "active",
      })
      .returning({ id: projectSprints.id });
    const elapsed = sprintDayOf(window, today);
    const days = Array.from({ length: elapsed }, (_, index) => index + 1);
    if (days.length) {
      await db
        .insert(projectSprintSnapshots)
        .values(snapshotValues(active.id, window.startDate, committed, days, (day) => Math.round((done * day) / Math.max(1, elapsed))));
    }
  }
}

/* ---------- finance backfill ---------- */



/** Internal memo reset for the sprint backfill; aggregated by the workspace seed seam. */
export function resetSprintsMemo(): void {
  sprints = null;
}
