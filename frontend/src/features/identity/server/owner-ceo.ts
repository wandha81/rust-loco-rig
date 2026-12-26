import "server-only";
import { resolveCeo } from "@/platform/auth/ceo";
import { agentRosterRepository, type AgentRosterDTO } from "@/features/agents";

/**
 * The sole valid owner-CEO for the live workspace, read fresh on every call. A CEO-ranked bot
 * that is not the owner never qualifies, and the shared login never distinguishes people.
 */
export async function workspaceCeo(): Promise<{ bot: AgentRosterDTO } | null> {
  const agents = await agentRosterRepository.listRoster();
  const bot = resolveCeo(agents);
  return bot ? { bot } : null;
}
