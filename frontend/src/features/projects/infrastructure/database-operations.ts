import "server-only";
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { normalizeManagementStyle } from "@/shared/management-style";;
import { TASK_STATUSES, type TaskStatus } from "@/shared/model";
import { ToolExecutionError } from "@/features/tooling";
import type { ToolAuthorizationPrincipal } from "@/ai/tools/contracts";
import { assertDatabaseEnabled, requireProjectParticipant, validateAssignee } from "@/features/tooling";
import type { ProjectsListInput, ProjectGetInput, TasksListInput, TaskCreateInput, TaskUpdateInput, ToolProjectDTO, ToolTaskDTO } from "./database-types";

type ProjectProjection = Pick<
  typeof s.projects.$inferSelect,
  "id" | "code" | "name" | "summary" | "leadId" | "startDate" | "dueDate" | "priorityLevel" | "kind" | "managementStyle" | "archivedAt"
>;

function mapProject(row: ProjectProjection): ToolProjectDTO {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    summary: row.summary,
    leadId: row.leadId,
    startDate: row.startDate,
    dueDate: row.dueDate,
    priorityLevel: row.priorityLevel,
    kind: row.kind,
    managementStyle: normalizeManagementStyle(row.managementStyle),
    archivedAt: row.archivedAt?.toISOString() ?? null,
  };
}

function mapTask(row: typeof s.tasks.$inferSelect): ToolTaskDTO {
  if (!TASK_STATUSES.includes(row.status as TaskStatus)) {
    throw new ToolExecutionError("validation", "Stored task has an unsupported status.");
  }
  return {
    id: row.id,
    projectId: row.projectId,
    assigneeId: row.assigneeId,
    title: row.title,
    status: row.status as TaskStatus,
    points: row.points,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listDatabaseProjects(args: ProjectsListInput): Promise<ToolProjectDTO[]> {
  assertDatabaseEnabled();
  const selection = {
    id: s.projects.id,
    code: s.projects.code,
    name: s.projects.name,
    summary: s.projects.summary,
    leadId: s.projects.leadId,
    startDate: s.projects.startDate,
    dueDate: s.projects.dueDate,
    priorityLevel: s.projects.priorityLevel,
    kind: s.projects.kind,
    managementStyle: s.projects.managementStyle,
    archivedAt: s.projects.archivedAt,
  };
  const base = db.select(selection).from(s.projects);
  const filtered = args.status === "active"
    ? base.where(isNull(s.projects.archivedAt))
    : args.status === "archived"
      ? base.where(isNotNull(s.projects.archivedAt))
      : base;
  const rows = await filtered.orderBy(asc(s.projects.id)).limit(args.limit).offset(args.offset);
  return rows.map(mapProject);
}

export async function getDatabaseProject(args: ProjectGetInput): Promise<ToolProjectDTO | null> {
  assertDatabaseEnabled();
  const [row] = await db
    .select({
      id: s.projects.id,
      code: s.projects.code,
      name: s.projects.name,
      summary: s.projects.summary,
      leadId: s.projects.leadId,
      startDate: s.projects.startDate,
      dueDate: s.projects.dueDate,
      priorityLevel: s.projects.priorityLevel,
      kind: s.projects.kind,
      managementStyle: s.projects.managementStyle,
      archivedAt: s.projects.archivedAt,
    })
    .from(s.projects)
    .where(eq(s.projects.id, args.id))
    .limit(1);
  return row ? mapProject(row) : null;
}

export async function listDatabaseTasks(args: TasksListInput): Promise<ToolTaskDTO[]> {
  assertDatabaseEnabled();
  const filter = args.status
    ? and(eq(s.tasks.projectId, args.projectId), eq(s.tasks.status, args.status))
    : eq(s.tasks.projectId, args.projectId);
  const rows = await db
    .select()
    .from(s.tasks)
    .where(filter)
    .orderBy(asc(s.tasks.id))
    .limit(args.limit)
    .offset(args.offset);
  return rows.map(mapTask);
}
export async function createDatabaseTask(args: TaskCreateInput, principal: ToolAuthorizationPrincipal): Promise<ToolTaskDTO> {
  assertDatabaseEnabled();
  await requireProjectParticipant(principal.agentId, args.projectId);
  await validateAssignee(args.projectId, args.assigneeId);
  const [row] = await db
    .insert(s.tasks)
    .values({
      projectId: args.projectId,
      assigneeId: args.assigneeId,
      title: args.title,
      points: args.points,
      status: "todo",
      updatedAt: new Date(),
    })
    .returning();
  if (!row) throw new ToolExecutionError("internal", "The task could not be created.");
  return mapTask(row);
}

export async function updateDatabaseTask(args: TaskUpdateInput, principal: ToolAuthorizationPrincipal): Promise<ToolTaskDTO> {
  assertDatabaseEnabled();
  const [existing] = await db.select().from(s.tasks).where(eq(s.tasks.id, args.id)).limit(1);
  if (!existing) throw new ToolExecutionError("not_found", "That task no longer exists.");
  await requireProjectParticipant(principal.agentId, existing.projectId);
  if (Object.hasOwn(args.patch, "assigneeId")) await validateAssignee(existing.projectId, args.patch.assigneeId ?? null);
  const values: Partial<typeof s.tasks.$inferInsert> = { updatedAt: new Date() };
  if (args.patch.title !== undefined) values.title = args.patch.title;
  if (args.patch.status !== undefined) values.status = args.patch.status;
  if (args.patch.points !== undefined) values.points = args.patch.points;
  if (Object.hasOwn(args.patch, "assigneeId")) values.assigneeId = args.patch.assigneeId ?? null;
  const [row] = await db.update(s.tasks).set(values).where(eq(s.tasks.id, args.id)).returning();
  if (!row) throw new ToolExecutionError("not_found", "That task no longer exists.");
  return mapTask(row);
}
