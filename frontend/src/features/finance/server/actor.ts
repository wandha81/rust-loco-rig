import "server-only";
import { resolveCeo } from "@/platform/auth/ceo";
import { actingBotFor } from "@/features/projects";
import type { Workspace } from "@/features/workspace";
import type { AgentRosterDTO } from "@/features/agents";
import type { FinanceView } from "../domain/types";

/**
 * The bot the finance view speaks as: the owner for CEO, the sitting C-suite for the rest,
 * and a manager for any other lens. Resolution is a projection over the already-loaded
 * workspace — it never widens or narrows who may write; the write gate is separate.
 */
export function botForView(workspace: Pick<Workspace, "agents">, view: FinanceView): AgentRosterDTO | null {
  if (view === "ceo") return resolveCeo(workspace.agents);
  if (view === "cfo") return workspace.agents.find((agent) => agent.rank === "cfo") ?? null;
  if (view === "cto") return workspace.agents.find((agent) => agent.rank === "cto") ?? null;
  return actingBotFor("manager", workspace.agents);
}
