import "server-only";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { and, eq, isNull } from "drizzle-orm";
import { isRank, type Rank } from "@/shared/rank";;
import { ToolExecutionError } from "../domain/errors";

const PM_CAPABLE_RANKS = new Set<Rank>(["ceo", "cto", "coo", "director", "vp", "gm", "manager"]);

interface AuthorizedBot {
  id: number;
  name: string;
  rank: Rank;
}

export async function requireActiveBot(agentId: number | null): Promise<AuthorizedBot> {
  if (agentId === null) throw new ToolExecutionError("denied", "A requesting bot is required for Google Drive MCP tools.");
  const [agent] = await db
    .select({ id: s.agents.id, name: s.agents.name, rank: s.agents.rank, isRetired: s.agents.isRetired })
    .from(s.agents)
    .where(eq(s.agents.id, agentId))
    .limit(1);
  if (!agent || agent.isRetired || !isRank(agent.rank)) {
    throw new ToolExecutionError("denied", "The requesting bot is not active.");
  }
  return { id: agent.id, name: agent.name, rank: agent.rank };
}

export async function requireProjectManagerBot(bot: AuthorizedBot, rimoraProjectId?: number): Promise<void> {
  if (rimoraProjectId !== undefined) {
    const [project] = await db.select().from(s.projects).where(eq(s.projects.id, rimoraProjectId)).limit(1);
    if (!project) throw new ToolExecutionError("not_found", "The referenced RIMORA project no longer exists.");
    if (project.archivedAt) throw new ToolExecutionError("denied", "Restore the RIMORA project before writing Google Drive artifacts for it.");
    if (bot.rank === "ceo" || bot.rank === "cto" || project.leadId === bot.id) return;
    if (!PM_CAPABLE_RANKS.has(bot.rank)) {
      throw new ToolExecutionError("denied", "Only an assigned project management bot (Manager+ or project lead) may write Google Drive artifacts.");
    }
    const [membership] = await db
      .select({ agentId: s.projectMembers.agentId })
      .from(s.projectMembers)
      .where(and(eq(s.projectMembers.projectId, rimoraProjectId), eq(s.projectMembers.agentId, bot.id)))
      .limit(1);
    if (!membership) {
      throw new ToolExecutionError("denied", "The requesting project management bot is not assigned to that RIMORA project.");
    }
    return;
  }

  if (PM_CAPABLE_RANKS.has(bot.rank)) return;
  const [ledProject] = await db
    .select({ id: s.projects.id })
    .from(s.projects)
    .where(and(eq(s.projects.leadId, bot.id), isNull(s.projects.archivedAt)))
    .limit(1);
  if (!ledProject) {
    throw new ToolExecutionError("denied", "Only an assigned project management bot (Manager+ or active project lead) may execute Google Drive writes.");
  }
}

export async function recordLinkedActivity(rimoraProjectId: number | undefined, bot: AuthorizedBot, action: string, detail: string): Promise<void> {
  if (rimoraProjectId === undefined) return;
  await db.insert(s.projectActivity).values({
    projectId: rimoraProjectId,
    actorId: bot.id,
    actorName: bot.name,
    action,
    detail: detail.slice(0, 400),
  });
}
