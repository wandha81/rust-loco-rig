import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agentSwarmMappings, agents, employeeAccounts, orchestrationEvents } from "@/platform/db/schema/index";
import { normalizeDepartment, sameDepartmentScope } from "../domain/department-scope";

const MANAGER_RANKS = new Set(["ceo", "director", "vp", "gm", "manager"]);

export async function getSwarmManagerContext(accountId: number, managerAgentId: number, department: string) {
  const normalizedDepartment = normalizeDepartment(department);
  if (!normalizedDepartment) return null;
  const [manager] = await db.select({ id: agents.id, rank: agents.rank, department: agents.department })
    .from(agents).where(eq(agents.id, managerAgentId)).limit(1);
  if (!manager || !MANAGER_RANKS.has(manager.rank) || !sameDepartmentScope(department, manager.department)) return null;
  return { accountId, managerAgentId, department: normalizedDepartment };
}

export async function getSwarmDepartmentEmployees(department: string) {
  const rows = await db.select({
    accountId: employeeAccounts.id,
    fullName: employeeAccounts.fullName,
    ratihAgentId: agents.id,
    ratihAgentName: agents.name,
    accountDepartment: employeeAccounts.department,
    agentDepartment: agents.department,
    isActive: employeeAccounts.isActive,
    isRetired: agents.isRetired,
  }).from(employeeAccounts).innerJoin(agents, eq(agents.id, employeeAccounts.agentId))
    .where(and(
      eq(employeeAccounts.isActive, true),
      eq(agents.isRetired, false),
      sql`lower(trim(${employeeAccounts.department})) = ${normalizeDepartment(department)}`,
      sql`lower(trim(${agents.department})) = ${normalizeDepartment(department)}`,
    )).limit(500);
  return rows;
}

export async function getSwarmReservedAgentIds(): Promise<Set<string>> {
  const rows = await db.select({ swarmAgentId: agentSwarmMappings.swarmAgentId }).from(agentSwarmMappings)
    .where(eq(agentSwarmMappings.isActive, true)).limit(1_000);
  return new Set(rows.map((row) => row.swarmAgentId));
}

export async function getSwarmCurrentMappings(department: string) {
  const normalized = normalizeDepartment(department);
  const rows = await db.select({
    id: agentSwarmMappings.id,
    accountId: employeeAccounts.id,
    employeeName: employeeAccounts.fullName,
    employeeDepartment: employeeAccounts.department,
    ratihAgentId: agents.id,
    ratihAgentName: agents.name,
    agentDepartment: agents.department,
    swarmAgentId: agentSwarmMappings.swarmAgentId,
    role: agentSwarmMappings.role,
    modelLabel: agentSwarmMappings.modelLabel,
    isActive: agentSwarmMappings.isActive,
    employeeActive: employeeAccounts.isActive,
    agentRetired: agents.isRetired,
  }).from(agentSwarmMappings)
    .innerJoin(employeeAccounts, eq(employeeAccounts.id, agentSwarmMappings.employeeAccountId))
    .innerJoin(agents, eq(agents.id, agentSwarmMappings.ratihAgentId))
    .where(and(
      eq(agentSwarmMappings.isActive, true),
      eq(employeeAccounts.isActive, true),
      eq(agents.isRetired, false),
      sql`lower(trim(${employeeAccounts.department})) = ${normalized}`,
      sql`lower(trim(${agents.department})) = ${normalized}`,
    )).limit(500);
  return rows;
}

export async function createSwarmMapping(input: {
  employeeAccountId: number;
  ratihAgentId: number;
  swarmAgentId: string;
  role: "lead" | "worker";
  modelLabel: string;
  actorEmployeeAccountId: number;
  actorRatihAgentId: number;
}) {
  const [created] = await db.insert(agentSwarmMappings).values({
    employeeAccountId: input.employeeAccountId,
    ratihAgentId: input.ratihAgentId,
    swarmAgentId: input.swarmAgentId,
    role: input.role,
    modelLabel: input.modelLabel,
  }).returning({ id: agentSwarmMappings.id });
  await db.insert(orchestrationEvents).values({
    actorEmployeeAccountId: input.actorEmployeeAccountId,
    actorRatihAgentId: input.actorRatihAgentId,
    targetRatihAgentId: input.ratihAgentId,
    action: "mapping_created",
    outcome: input.role,
  });
  return created;
}

export async function revokeSwarmMapping(input: {
  mappingId: number;
  ratihAgentId: number;
  actorEmployeeAccountId: number;
  actorRatihAgentId: number;
}) {
  await db.update(agentSwarmMappings).set({ isActive: false, updatedAt: new Date() })
    .where(and(eq(agentSwarmMappings.id, input.mappingId), eq(agentSwarmMappings.isActive, true)));
  await db.insert(orchestrationEvents).values({
    actorEmployeeAccountId: input.actorEmployeeAccountId,
    actorRatihAgentId: input.actorRatihAgentId,
    targetRatihAgentId: input.ratihAgentId,
    action: "mapping_revoked",
    outcome: "revoked",
  });
}

export async function recordSwarmModelConfiguration(input: {
  mappingId: number;
  ratihAgentId: number;
  actorEmployeeAccountId: number;
  actorRatihAgentId: number;
  modelLabel: string;
}) {
  await db.update(agentSwarmMappings).set({ modelLabel: input.modelLabel, updatedAt: new Date() })
    .where(and(eq(agentSwarmMappings.id, input.mappingId), eq(agentSwarmMappings.isActive, true)));
  await db.insert(orchestrationEvents).values({
    actorEmployeeAccountId: input.actorEmployeeAccountId,
    actorRatihAgentId: input.actorRatihAgentId,
    targetRatihAgentId: input.ratihAgentId,
    action: "model_configured",
    outcome: "updated",
  });
}

export async function recordSwarmTaskDispatch(input: {
  actorEmployeeAccountId: number;
  actorRatihAgentId: number;
  targetRatihAgentId: number;
  externalTaskId: string;
}) {
  await db.insert(orchestrationEvents).values({
    actorEmployeeAccountId: input.actorEmployeeAccountId,
    actorRatihAgentId: input.actorRatihAgentId,
    targetRatihAgentId: input.targetRatihAgentId,
    externalTaskId: input.externalTaskId,
    action: "task_dispatched",
    outcome: "accepted",
  });
}
