import "server-only";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { employeeFallbackTasks, notifications } from "@/platform/db/schema/index";
import { getEmployeeOpenTasks } from "./workstation-tasks";
import { AgentSwarmError, listSwarmAgents } from "@/features/employee/infrastructure/agent-swarm";;
import type { EmployeeOpenTask, SmartWorkstationData } from "@/features/employee/types";
import type { EmployeePrincipal } from "./session";
import type { NotificationCategory } from "@/features/notifications";
import { getSmartWorkstationPreferences } from "./workstation-preferences";
import { envValue } from "@/platform/config/env";


const URGENT_CATEGORIES = new Set(["blocked_task", "meeting_summon"]);

async function getSwarmConnectionState(): Promise<SmartWorkstationData["integrations"]["swarm"]> {
  if (!envValue("AGENT_SWARM_API_URL")?.trim() || !envValue("AGENT_SWARM_API_KEY")?.trim()) return "setup_required";
  try {
    await listSwarmAgents();
    return "connected";
  } catch (error) {
    if (error instanceof AgentSwarmError && error.category === "not_configured") return "setup_required";
    return "unavailable";
  }
}

export async function getSmartWorkstationData(principal: EmployeePrincipal): Promise<SmartWorkstationData> {
  const [tasks, fallbackRows, preference, rows, swarmState] = await Promise.all([
    getEmployeeOpenTasks(principal.bot.id),
    db.select({
      id: employeeFallbackTasks.id,
      title: employeeFallbackTasks.title,
      details: employeeFallbackTasks.details,
      status: employeeFallbackTasks.status,
      employeeResponse: employeeFallbackTasks.employeeResponse,
      createdAt: employeeFallbackTasks.createdAt,
    }).from(employeeFallbackTasks)
      .where(eq(employeeFallbackTasks.assignedAccountId, principal.accountId))
      .orderBy(desc(employeeFallbackTasks.createdAt), desc(employeeFallbackTasks.id))
      .limit(20),
    getSmartWorkstationPreferences(principal.accountId),
    db.select({
      category: notifications.category,
      title: notifications.title,
      body: notifications.body,
      createdAt: notifications.createdAt,
    }).from(notifications)
      .where(and(eq(notifications.agentId, principal.bot.id), isNull(notifications.dismissedAt)))
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(20),
    getSwarmConnectionState(),
  ]);

  const notices = rows
    .filter((row) => preference.notificationThreshold === "all" || URGENT_CATEGORIES.has(row.category))
    .slice(0, 10)
    .map((row) => ({
      category: row.category as NotificationCategory,
      title: row.title,
      body: row.body.slice(0, 280),
      createdAt: row.createdAt.toISOString(),
      isUrgent: URGENT_CATEGORIES.has(row.category),
    }));

  return {
    tasks,
    fallbackTasks: fallbackRows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
    notices,
    preferences: preference,
    integrations: { gmail: "setup_required", jira: "setup_required", swarm: swarmState },
  };
}
