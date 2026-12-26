import "server-only";
import { getActingRole } from "@/features/identity";
import { agentRosterRepository } from "@/features/agents";
import { actingBotFor } from "@/features/projects";
import type { ApprovalRequestInput, NoProject } from "../application/approval-requests";
import type { PendingApproval, PendingQuery } from "../application/pending-approvals";

/**
 * The same three public pieces `src/features/projects/server/acting-context.ts` composes: the
 * cookie-held role rule stays owned by `getActingRole`, the role-to-bot rule by `actingBotFor`.
 * Neither rule is restated here; only the read order is.
 */
async function acting(): Promise<{ role: string; bot: { id: number; name: string } | null }> {
  const [role, agents] = await Promise.all([getActingRole(), agentRosterRepository.listRoster()]);
  const bot = actingBotFor(role, agents);
  return { role, bot: bot ? { id: bot.id, name: bot.name } : null };
}

/**
 * The legacy approval helper is imported lazily, exactly as the inline action did, so the token
 * signing and channel machinery is only loaded on the paths that need it.
 */
export const approvalRepository = {
  acting,
  async create(input: ApprovalRequestInput & NoProject) {
    const { createApprovalRequest } = await import("./remote-approval-store");
    const created = await createApprovalRequest(input);
    return created ? { id: created.request.id, expiresAt: created.request.expiresAt } : null;
  },
  async list(query: PendingQuery): Promise<PendingApproval[]> {
    const { listPendingApprovals } = await import("./remote-approval-store");
    return listPendingApprovals(query);
  },
};
