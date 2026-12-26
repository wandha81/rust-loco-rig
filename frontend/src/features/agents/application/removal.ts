import type { ActionResult } from "@/shared/result";

export interface AgentRemovalRepository {
  prepare(): Promise<void>;
  candidate(id: number): Promise<{ id: number; isOwner: boolean; isRetired: boolean } | undefined>;
  activeEmployee(id: number): Promise<{ id: number; fullName: string } | undefined>;
  removeWithSnapshots(id: number): Promise<void>;
}

export async function removeStaffAgent(id: number, repo: AgentRemovalRepository): Promise<ActionResult> {
  await repo.prepare();
  const agent = await repo.candidate(id);
  if (!agent) return { ok: false, error: "That bot no longer exists." };
  if (agent.isRetired) return { ok: false, error: "That bot is already retired; its historical records are being preserved." };
  if (agent.isOwner) return { ok: false, error: "The CEO bot is protected and cannot be removed." };

  const boundEmployee = await repo.activeEmployee(id);
  if (boundEmployee) {
    return { ok: false, error: `${boundEmployee.fullName} is registered as this bot's employee. Deactivate the employee account from the agent console before removing the bot.` };
  }
  await repo.removeWithSnapshots(id);
  return { ok: true, data: null };
}
