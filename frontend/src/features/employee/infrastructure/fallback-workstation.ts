import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agents, employeeAccounts, employeeFallbackTasks, orchestrationEvents } from "@/platform/db/schema/index";
import { normalizeDepartment, sameDepartmentScope } from "../domain/department-scope";

const MANAGER_RANKS = new Set(["ceo", "director", "vp", "gm", "manager"]);

export async function getFallbackManagerDepartment(agentId: number, accountDepartment: string) {
  const [manager] = await db.select({ rank: agents.rank, department: agents.department })
    .from(agents).where(eq(agents.id, agentId)).limit(1);
  const department = normalizeDepartment(accountDepartment);
  if (!manager || !MANAGER_RANKS.has(manager.rank) || !sameDepartmentScope(department, manager.department)) return null;
  return department;
}

export async function listFallbackDepartmentEmployees(department: string) {
  return db.select({
    accountId: employeeAccounts.id,
    fullName: employeeAccounts.fullName,
    agentName: agents.name,
    agentId: agents.id,
  }).from(employeeAccounts).innerJoin(agents, eq(agents.id, employeeAccounts.agentId))
    .where(and(
      eq(employeeAccounts.isActive, true),
      eq(agents.isRetired, false),
      sql`lower(trim(${employeeAccounts.department})) = ${department}`,
      sql`lower(trim(${agents.department})) = ${department}`,
    )).orderBy(employeeAccounts.fullName).limit(500);
}

export async function listFallbackDepartmentTasks(department: string) {
  return db.select({
    id: employeeFallbackTasks.id,
    assignedAccountId: employeeFallbackTasks.assignedAccountId,
    employeeName: employeeAccounts.fullName,
    agentName: agents.name,
    title: employeeFallbackTasks.title,
    details: employeeFallbackTasks.details,
    status: employeeFallbackTasks.status,
    employeeResponse: employeeFallbackTasks.employeeResponse,
    createdAt: employeeFallbackTasks.createdAt,
    updatedAt: employeeFallbackTasks.updatedAt,
  }).from(employeeFallbackTasks)
    .innerJoin(employeeAccounts, eq(employeeAccounts.id, employeeFallbackTasks.assignedAccountId))
    .innerJoin(agents, eq(agents.id, employeeFallbackTasks.assignedRatihAgentId))
    .where(and(
      eq(employeeAccounts.isActive, true),
      eq(agents.isRetired, false),
      sql`lower(trim(${employeeFallbackTasks.department})) = ${department}`,
      sql`lower(trim(${employeeAccounts.department})) = ${department}`,
      sql`lower(trim(${agents.department})) = ${department}`,
    )).orderBy(desc(employeeFallbackTasks.createdAt), desc(employeeFallbackTasks.id)).limit(100);
}

export async function createFallbackTask(input: {
  createdByAccountId: number;
  createdByRatihAgentId: number;
  assignedAccountId: number;
  assignedRatihAgentId: number;
  department: string;
  title: string;
  details: string;
}) {
  const now = new Date();
  const [created] = await db.insert(employeeFallbackTasks).values({
    ...input, status: "pending", createdAt: now, updatedAt: now,
  }).returning({ id: employeeFallbackTasks.id, assignedRatihAgentId: employeeFallbackTasks.assignedRatihAgentId });
  if (!created) return null;
  await db.insert(orchestrationEvents).values({
    actorEmployeeAccountId: input.createdByAccountId,
    actorRatihAgentId: input.createdByRatihAgentId,
    targetRatihAgentId: created.assignedRatihAgentId,
    action: "fallback_task_created",
    outcome: "queued_locally",
  });
  return created;
}

export async function getAssignedFallbackTask(taskId: number, accountId: number) {
  const [task] = await db.select().from(employeeFallbackTasks).where(and(
    eq(employeeFallbackTasks.id, taskId), eq(employeeFallbackTasks.assignedAccountId, accountId),
  )).limit(1);
  return task ?? null;
}

export async function transitionFallbackTask(input: {
  taskId: number;
  accountId: number;
  agentId: number;
  currentStatus: string;
  nextStatus: "acknowledged" | "completed";
  response: string;
  previousResponse: string;
}) {
  const now = new Date();
  const result = await db.update(employeeFallbackTasks).set({
    status: input.nextStatus,
    employeeResponse: input.nextStatus === "completed" ? input.response : input.previousResponse,
    updatedAt: now,
    ...(input.nextStatus === "acknowledged" ? { acknowledgedAt: now } : {}),
    ...(input.nextStatus === "completed" ? { completedAt: now } : {}),
  }).where(and(
    eq(employeeFallbackTasks.id, input.taskId),
    eq(employeeFallbackTasks.assignedAccountId, input.accountId),
    eq(employeeFallbackTasks.status, input.currentStatus),
  )).returning({ id: employeeFallbackTasks.id });
  if (!result.length) return false;
  await db.insert(orchestrationEvents).values({
    actorEmployeeAccountId: input.accountId,
    actorRatihAgentId: input.agentId,
    targetRatihAgentId: input.agentId,
    action: input.nextStatus === "acknowledged" ? "fallback_task_acknowledged" : "fallback_task_completed",
    outcome: input.nextStatus,
  });
  return true;
}
