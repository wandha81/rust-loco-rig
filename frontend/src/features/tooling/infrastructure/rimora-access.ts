import "server-only";
import { and, eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { isRank, type Rank } from "@/shared/rank";;
import type { ActingRole } from "@/features/projects";
import { ToolExecutionError } from "../domain/errors";
import { toolCapabilityFlagEnabled } from "@/platform/config/tool-flags";

export interface AuthorizedAgent {
  id: number;
  name: string;
  title: string;
  tier: string;
  rank: Rank;
  department: string;
  room: string;
  isOwner: boolean;
}

export async function requireActiveAgent(agentId: number | null): Promise<AuthorizedAgent> {
  if (agentId === null) {
    throw new ToolExecutionError("denied", "A requesting bot is required for this RIMORA API operation.");
  }
  const [agent] = await db
    .select({
      id: s.agents.id,
      name: s.agents.name,
      title: s.agents.title,
      tier: s.agents.tier,
      rank: s.agents.rank,
      department: s.agents.department,
      room: s.agents.room,
      isOwner: s.agents.isOwner,
      isRetired: s.agents.isRetired,
    })
    .from(s.agents)
    .where(eq(s.agents.id, agentId))
    .limit(1);
  if (!agent || agent.isRetired || !isRank(agent.rank)) {
    throw new ToolExecutionError("denied", "The requesting bot is not active.");
  }
  return {
    id: agent.id,
    name: agent.name,
    title: agent.title,
    tier: agent.tier,
    rank: agent.rank,
    department: agent.department,
    room: agent.room,
    isOwner: agent.isOwner,
  };
}

export async function requireActiveProject(projectId: number) {
  const [project] = await db.select().from(s.projects).where(eq(s.projects.id, projectId)).limit(1);
  if (!project) throw new ToolExecutionError("not_found", "That project no longer exists.");
  if (project.archivedAt) throw new ToolExecutionError("denied", "Restore the project before modifying it.");
  return project;
}

export function assertRimoraApiEnabled(): void {
  if (!toolCapabilityFlagEnabled("rimora")) {
    throw new ToolExecutionError("denied", "RIMORA workspace API capability disabled.");
  }
}

export function actingRoleForRank(rank: Rank): ActingRole | null {
  if (rank === "ceo" || rank === "cto") return "cto";
  if (rank === "director" || rank === "vp" || rank === "gm" || rank === "manager") return "manager";
  return null;
}

const MANAGEMENT_RANKS = new Set<Rank>(["ceo", "cfo", "cto", "coo", "director", "vp", "gm", "manager"]);

export async function requireProjectParticipantOrManagement(agent: AuthorizedAgent, projectId: number): Promise<void> {
  const project = await requireActiveProject(projectId);
  if (project.leadId === agent.id || MANAGEMENT_RANKS.has(agent.rank)) return;
  const [membership] = await db
    .select({ agentId: s.projectMembers.agentId })
    .from(s.projectMembers)
    .where(and(eq(s.projectMembers.projectId, projectId), eq(s.projectMembers.agentId, agent.id)))
    .limit(1);
  if (!membership) {
    throw new ToolExecutionError("denied", "The requesting bot must be assigned to this project or hold a management rank.");
  }
}

export function isRimoraManagementRank(rank: Rank): boolean {
  return MANAGEMENT_RANKS.has(rank);
}

export function requireRimoraRanks(agent: AuthorizedAgent, allowed: Pick<ReadonlySet<Rank>, "has">, message: string): void {
  if (!allowed.has(agent.rank)) {
    throw new ToolExecutionError("denied", message);
  }
}

const HIGHER_MGMT_RANKS = new Set<Rank>(["ceo", "cfo", "cto", "coo", "director", "vp", "gm"]);

export function isRimoraHigherManagementRank(rank: Rank): boolean {
  return HIGHER_MGMT_RANKS.has(rank);
}

const C_SUITE_RANKS = new Set<Rank>(["ceo", "cfo", "cto", "coo"]);

export function isRimoraCSuiteRank(rank: Rank): boolean {
  return C_SUITE_RANKS.has(rank);
}
