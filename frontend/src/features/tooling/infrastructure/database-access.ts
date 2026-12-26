import "server-only";
import { and, eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { ToolExecutionError } from "../domain/errors";
import { toolCapabilityFlagEnabled } from "@/platform/config/tool-flags";

async function activeProject(projectId: number): Promise<typeof s.projects.$inferSelect> {
  const [project] = await db.select().from(s.projects).where(eq(s.projects.id, projectId)).limit(1);
  if (!project) throw new ToolExecutionError("not_found", "That project no longer exists.");
  if (project.archivedAt) throw new ToolExecutionError("denied", "Restore the project before changing its tasks or phase.");
  return project;
}

export type AuthorizedAgent = { id: number; name: string; rank: string };

/** The first half of every database mutation check: a live, non-retired requesting bot. */
export async function requireActiveAgent(agentId: number | null): Promise<AuthorizedAgent> {
  if (agentId === null) throw new ToolExecutionError("denied", "A requesting bot is required for this database mutation.");
  const [agent] = await db
    .select({ id: s.agents.id, name: s.agents.name, rank: s.agents.rank, isRetired: s.agents.isRetired })
    .from(s.agents)
    .where(eq(s.agents.id, agentId))
    .limit(1);
  if (!agent || agent.isRetired) throw new ToolExecutionError("denied", "The requesting bot is not active.");
  return { id: agent.id, name: agent.name, rank: agent.rank };
}

export async function requireProjectParticipant(agentId: number | null, projectId: number): Promise<AuthorizedAgent> {
  const agent = await requireActiveAgent(agentId);
  const project = await activeProject(projectId);
  if (project.leadId !== agent.id) {
    const [membership] = await db
      .select({ agentId: s.projectMembers.agentId })
      .from(s.projectMembers)
      .where(and(eq(s.projectMembers.projectId, projectId), eq(s.projectMembers.agentId, agent.id)))
      .limit(1);
    if (!membership) throw new ToolExecutionError("denied", "The requesting bot is not assigned to that project.");
  }
  return agent;
}

export async function validateAssignee(projectId: number, assigneeId: number | null): Promise<void> {
  if (assigneeId === null) return;
  const [agent] = await db
    .select({ id: s.agents.id, isRetired: s.agents.isRetired })
    .from(s.agents)
    .where(eq(s.agents.id, assigneeId))
    .limit(1);
  if (!agent || agent.isRetired) throw new ToolExecutionError("validation", "Choose an active project assignee.");
  const project = await activeProject(projectId);
  if (project.leadId !== assigneeId) {
    const [membership] = await db
      .select({ agentId: s.projectMembers.agentId })
      .from(s.projectMembers)
      .where(and(eq(s.projectMembers.projectId, projectId), eq(s.projectMembers.agentId, assigneeId)))
      .limit(1);
    if (!membership) throw new ToolExecutionError("validation", "The assignee must be assigned to this project first.");
  }
}

export async function projectIdForTask(taskId: number): Promise<number> {
  const [row] = await db.select({ projectId: s.tasks.projectId }).from(s.tasks).where(eq(s.tasks.id, taskId)).limit(1);
  if (!row) throw new ToolExecutionError("not_found", "That task no longer exists.");
  return row.projectId;
}

export function assertDatabaseEnabled(): void {
  if (!toolCapabilityFlagEnabled("database")) {
    throw new ToolExecutionError("denied", "Database capability disabled.");
  }
}
