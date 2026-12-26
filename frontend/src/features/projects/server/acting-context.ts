import "server-only";
import { getActingRole } from "@/features/identity";
import { actingBotFor } from "../domain/project-policy";
import { projectActionContextRepository, type ProjectActionContextWorkspace } from "../infrastructure/action-context";

export interface ActingContext {
  role: Awaited<ReturnType<typeof getActingRole>>;
  bot: Awaited<ReturnType<typeof projectActionContextRepository.load>>["agents"][number] | null;
  workspace: ProjectActionContextWorkspace;
}

export async function actingContext(): Promise<ActingContext> {
  const [role, workspace] = await Promise.all([getActingRole(), projectActionContextRepository.load()]);
  return { role, workspace, bot: actingBotFor(role, workspace.agents) };
}
