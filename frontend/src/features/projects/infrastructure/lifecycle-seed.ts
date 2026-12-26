import {
  agents,
  projectActivity,
  projectMembers,
  projectPhases,
  projectReports,
  projects,
  tasks,
} from "@/platform/db/schema/index";
import { db } from "@/platform/db/client";
import { computeExpected, computeProgress, daysUntil } from "../domain/project";
import { defaultPhasePlan, localPhaseReport, localPhaseReview, SDLC_PHASES } from "@/shared/sdlc";
import { clampPriorityLevel, priorityLabelForLevel } from "@/shared/priority";

let lifecycle: Promise<void> | null = null;

/**
 * Gives every project its seven SDLC phases, and a first local review and report for
 * the phases the delivery has already passed. Idempotent: it only touches projects that
 * are missing phases or reports, and the unique `(project_id, phase)` index makes a
 * concurrent first request harmless.
 */
export function ensureProjectLifecycle(): Promise<void> {
  if (!lifecycle) {
    lifecycle = backfillLifecycle().catch((err) => {
      lifecycle = null;
      throw err;
    });
  }
  return lifecycle;
}

async function backfillLifecycle(): Promise<void> {
  const [projectRows, phaseRows, reportRows, activityRows, agentRows, memberRows, taskRows] = await Promise.all([
    db.select().from(projects),
    db.select({ projectId: projectPhases.projectId, phase: projectPhases.phase }).from(projectPhases),
    db.select({ projectId: projectReports.projectId, phase: projectReports.phase }).from(projectReports),
    db.select({ projectId: projectActivity.projectId }).from(projectActivity),
    db.select({ id: agents.id, name: agents.name }).from(agents),
    db.select().from(projectMembers),
    db.select({ projectId: tasks.projectId, title: tasks.title, status: tasks.status, points: tasks.points }).from(tasks),
  ]);
  if (!projectRows.length) return;

  const nameOf = (id: number | null) => (id === null ? "Unassigned" : agentRows.find((a) => a.id === id)?.name ?? "Unassigned");
  const phaseKeys = new Set(phaseRows.map((row) => `${row.projectId}:${row.phase}`));
  const reportKeys = new Set(reportRows.map((row) => `${row.projectId}:${row.phase}`));
  const activityProjects = new Set(activityRows.map((row) => row.projectId));
  const now = Date.now();

  for (const project of projectRows) {
    const complete = SDLC_PHASES.every((meta) => phaseKeys.has(`${project.id}:${meta.key}`));
    const projectTasks = taskRows.filter((row) => row.projectId === project.id);
    if (complete) {
      // Older rows can still predate the activity log; give them a starting entry once.
      if (!activityProjects.has(project.id)) {
        await db.insert(projectActivity).values({
          projectId: project.id,
          actorId: project.leadId,
          action: "created",
          detail: `${project.name} joined the tracked portfolio.`,
        });
      }
      continue;
    }

    const progress = computeProgress(projectTasks);
    const plan = defaultPhasePlan(progress);
    const startMs = Date.parse(`${project.startDate}T00:00:00Z`);
    const span = Math.max(86_400_000, now - startMs);
    const phaseDate = (index: number) => new Date(Math.min(now, startMs + (span * (index + 1)) / (SDLC_PHASES.length + 1)));

    const values = SDLC_PHASES.flatMap((meta, index) => {
      if (phaseKeys.has(`${project.id}:${meta.key}`)) return [];
      const status = plan[index];
      return [{
        projectId: project.id,
        phase: meta.key,
        position: meta.position,
        status,
        ownerId: project.leadId,
        startedAt: status === "pending" ? null : phaseDate(index - 1),
        completedAt: status === "completed" ? phaseDate(index) : null,
      }];
    });
    if (values.length) {
      await db.insert(projectPhases).values(values).onConflictDoNothing();
      for (const value of values) phaseKeys.add(`${project.id}:${value.phase}`);
    }

    const priorityLevel = clampPriorityLevel(project.priorityLevel);
    const facts = {
      name: project.name,
      code: project.code,
      summary: project.summary,
      startDate: project.startDate,
      dueDate: project.dueDate,
      progress,
      expected: computeExpected(project.startDate, project.dueDate),
      daysLeft: daysUntil(project.dueDate),
      priorityLabel: priorityLabelForLevel(priorityLevel),
      kind: project.kind,
      leadName: nameOf(project.leadId),
      teamNames: memberRows.filter((row) => row.projectId === project.id && row.agentId !== project.leadId).map((row) => nameOf(row.agentId)),
      tasks: projectTasks.map((row) => ({ title: row.title, status: row.status })),
    };

    for (const [index, meta] of SDLC_PHASES.entries()) {
      if (plan[index] !== "completed" || reportKeys.has(`${project.id}:${meta.key}`)) continue;
      const review = localPhaseReview(facts, meta.key);
      const report = localPhaseReport(facts, meta.key);
      await db.insert(projectReports).values([
        { projectId: project.id, phase: meta.key, kind: "review", summary: review.summary, body: review.body, source: "local", sourceLabel: "Local assistant", authorId: project.leadId, createdAt: phaseDate(index) },
        { projectId: project.id, phase: meta.key, kind: "report", summary: report.summary, body: report.body, source: "local", sourceLabel: "Local assistant", authorId: project.leadId, createdAt: phaseDate(index) },
      ]);
      reportKeys.add(`${project.id}:${meta.key}`);
    }

    if (!activityProjects.has(project.id)) {
      await db.insert(projectActivity).values({
        projectId: project.id,
        actorId: project.leadId,
        action: "created",
        detail: `${project.name} entered the portfolio with all seven SDLC phases on file.`,
      });
      activityProjects.add(project.id);
    }
  }
}

/* ---------- skill definitions ---------- */

