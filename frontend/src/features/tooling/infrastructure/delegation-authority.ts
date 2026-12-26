import "server-only";
import { and, eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import { agents, projectMembers, projects } from "@/platform/db/schema/index";
import { isRank } from "@/shared/rank";;
import { ToolExecutionError } from "../domain/errors";

/**
 * Who may dispatch a plan: the project's CTO.
 *
 * Resolved from the database on every call — the principal is the bot the route loaded, never
 * a value from the model. Two rules, both from `project-policy.ts` philosophy rather than a new
 * policy surface:
 *
 * - the principal must be a live `rank='cto'` bot, and
 * - it must be staffed on the project (member or lead) — a CTO from another portfolio cannot
 *   plan work into a team it does not own.
 *
 * Ranking *below* the CTO is not refused here: `dispatchDelegation` applies the rank policy it
 * is given, and staffing is what admission already verifies per child.
 */
export async function requireDispatchAuthority(agentId: number | null, projectId: number): Promise<{ id: number; name: string }> {
  if (agentId === null) throw new ToolExecutionError("denied", "A requesting bot is required to dispatch a plan.");
  const [agent] = await db
    .select({ id: agents.id, name: agents.name, rank: agents.rank, isRetired: agents.isRetired, isOwner: agents.isOwner })
    .from(agents)
    .where(eq(agents.id, agentId))
    .limit(1);
  if (!agent || agent.isRetired) throw new ToolExecutionError("denied", "The requesting bot is not active.");
  if (agent.isOwner || agent.rank !== "cto" || !isRank(agent.rank)) {
    throw new ToolExecutionError("denied", "Only a CTO-rank bot may dispatch a delegation plan.");
  }

  const [project] = await db
    .select({ id: projects.id, leadId: projects.leadId, archivedAt: projects.archivedAt })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!project) throw new ToolExecutionError("not_found", "That project no longer exists.");
  if (project.archivedAt) throw new ToolExecutionError("denied", "The project is archived; nothing was dispatched.");

  if (project.leadId !== agent.id) {
    const [membership] = await db
      .select({ agentId: projectMembers.agentId })
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.agentId, agent.id)))
      .limit(1);
    if (!membership) throw new ToolExecutionError("denied", "The requesting CTO is not staffed on that project.");
  }
  return { id: agent.id, name: agent.name };
}

/** Preserve the advertisement precheck's narrower rank-only projection. */
export async function delegationPrecheckAgent(agentId: number): Promise<{ rank: string } | undefined> {
  const [agent] = await db
    .select({ rank: agents.rank })
    .from(agents)
    .where(eq(agents.id, agentId))
    .limit(1);
  return agent;
}
