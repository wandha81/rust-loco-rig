import type { Rank } from "@/shared/rank";
import type { ActionResult } from "@/shared/result";

export interface RankRepository {
  prepare(): Promise<void>;
  rankTarget(id: number): Promise<{ id: number; name: string; isOwner: boolean; isRetired: boolean } | undefined>;
  setRank(id: number, rank: Rank): Promise<void>;
}

export interface DirectiveRepository {
  exists(id: number): Promise<boolean>;
  clearDirective(id: number): Promise<void>;
  setDirective(id: number, value: string): Promise<void>;
}

/** Rank changes never alter desk, room or tier. The CEO designation belongs to the owner alone. */
export async function saveAgentRank(id: number, rank: Rank, repo: RankRepository): Promise<ActionResult> {
  await repo.prepare();
  const agent = await repo.rankTarget(id);
  if (!agent) return { ok: false, error: "That bot no longer exists." };
  if (agent.isRetired) return { ok: false, error: "That bot is retired and cannot be reassigned." };
  if (agent.isOwner && rank !== "ceo") return { ok: false, error: `${agent.name} is the owner bot and stays at CEO level.` };
  if (!agent.isOwner && rank === "ceo") return { ok: false, error: "Only the owner bot can sit at CEO level." };
  await repo.setRank(id, rank);
  return { ok: true, data: null };
}

/** Unlike a rank change the existing directive check is existence-only, without a seed step. */
export async function saveBotDirective(
  agentId: number, directive: string, repo: DirectiveRepository,
): Promise<ActionResult<{ directive: string }>> {
  if (!await repo.exists(agentId)) return { ok: false, error: "That bot is no longer in the office.", fields: undefined };
  if (directive) await repo.setDirective(agentId, directive);
  else await repo.clearDirective(agentId);
  return { ok: true, data: { directive } };
}
