/**
 * MCP agent identity resolution (extracted from `mcp-auth.ts`): the signed-id
 * -> current, non-retired bot lookup shared by bearer auth and the OAuth
 * verifier. Leaf module so `mcp-oauth` never imports `mcp-auth` (cycle).
 */
import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agents } from "@/platform/db/schema/index";
import { isRank, type Rank } from "@/shared/rank";

export interface McpAgentIdentity {
  id: number;
  name: string;
  rank: Rank;
}

/** Resolve only a current, non-retired bot. A signed id is never sufficient on its own. */
export async function activeMcpAgent(agentId: number): Promise<McpAgentIdentity | null> {
  if (!Number.isSafeInteger(agentId) || agentId < 1) return null;
  const [agent] = await db
    .select({ id: agents.id, name: agents.name, rank: agents.rank, isRetired: agents.isRetired })
    .from(agents)
    .where(eq(agents.id, agentId))
    .limit(1);
  if (!agent || agent.isRetired || !isRank(agent.rank)) return null;
  return { id: agent.id, name: agent.name, rank: agent.rank };
}
