import "server-only";
import { db } from "@/platform/db/client";
import { projects } from "@/platform/db/schema/index";
import { ensureFinanceSeed, ensureForecastSeed } from "./seed";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import { agentRosterRepository } from "@/features/agents";
import type { AgentRosterDTO } from "@/features/agents";

export interface FinanceWriteContext {
  agents: AgentRosterDTO[];
  /** Project existence is the only project fact the finance write use cases require. */
  projects: { id: number }[];
}

/** Narrow lens, actor and project-existence input for finance writes; finance backfills stay available. */
export const financeWorkspace = {
  async load(): Promise<FinanceWriteContext> {
    await ensureSeed();
    await ensureFinanceSeed();
    await ensureForecastSeed();
    const [agents, rows] = await Promise.all([
      agentRosterRepository.listRoster() as Promise<AgentRosterDTO[]>,
      db.select({ id: projects.id }).from(projects),
    ]);
    return { agents, projects: rows };
  },
};
