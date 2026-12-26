import "server-only";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { projects, tasks } from "@/platform/db/schema/index";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import type { EmployeeOpenTask } from "@/features/employee/types";

const OPEN_TASK_STATUSES = ["todo", "in_progress", "review", "blocked"] as const;

/** Exact count of open tasks assigned to the employee's linked bot. */
export async function getEmployeeOpenTaskCount(agentId: number): Promise<number> {
  await ensureSeed();
  const [row] = await db.select({ total: count() }).from(tasks)
    .where(and(eq(tasks.assigneeId, agentId), inArray(tasks.status, [...OPEN_TASK_STATUSES])));
  return row?.total ?? 0;
}

/** Read-only facts about the pair's shared, open work — exposed only to their employee chat. */
export async function getEmployeeOpenTasks(agentId: number): Promise<EmployeeOpenTask[]> {
  await ensureSeed();
  const rows = await db.select({
    title: tasks.title,
    status: tasks.status,
    points: tasks.points,
    projectCode: projects.code,
    updatedAt: tasks.updatedAt,
  })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(eq(tasks.assigneeId, agentId), inArray(tasks.status, [...OPEN_TASK_STATUSES])))
    .orderBy(desc(tasks.updatedAt))
    .limit(10);
  return rows.map((row) => ({ title: row.title, status: row.status, points: row.points, projectCode: row.projectCode, updatedAt: row.updatedAt.toISOString() }));
}
