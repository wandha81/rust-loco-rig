import type { ActionResult } from "@/shared/result";
import { canAssignStaff, projectLoadByAgent, staffableAgents, type ActingRole } from "../domain/project-policy";
import { nameOfAgent, type LogProjectActivity } from "./activity";

interface StaffingWorkspace {
  agents: { id: number; name: string; tier: string }[];
  projects: { id: number; name: string; leadId: number | null; memberIds: number[]; archivedAt: string | null }[];
  projectPolicy: { maxProjectsPerStaff: number };
}

export interface MembershipDeps {
  context(): Promise<{ role: ActingRole; bot: { id: number } | null; workspace: StaffingWorkspace }>;
  repo: {
    addMember(projectId: number, agentId: number): Promise<void>;
    removeMember(projectId: number, agentId: number): Promise<void>;
  };
  activity: LogProjectActivity;
}

/** Staff a bot without exceeding the current portfolio load policy. */
export async function assignProjectMember(
  projectId: number, agentId: number, deps: MembershipDeps,
): Promise<ActionResult<{ load: number; changed: boolean }>> {
  const { role, bot, workspace } = await deps.context();
  const rule = canAssignStaff(role);
  if (!rule.ok) return { ok: false, error: rule.error ?? "Your role cannot staff projects." };
  const project = workspace.projects.find((entry) => entry.id === projectId);
  if (!project) return { ok: false, error: "That project is no longer on the board." };
  if (project.archivedAt) return { ok: false, error: "Restore the project before staffing it." };
  const agent = staffableAgents(workspace.agents).find((entry) => entry.id === agentId);
  if (!agent) return { ok: false, error: "That bot cannot be staffed on a project." };

  const load = projectLoadByAgent(workspace.projects);
  const current = load.get(agentId) ?? 0;
  if (project.memberIds.includes(agentId) || project.leadId === agentId) {
    return { ok: true, data: { load: current, changed: false } };
  }
  const max = workspace.projectPolicy.maxProjectsPerStaff;
  if (current >= max) {
    return {
      ok: false,
      error: `${agent.name} already carries ${current} projects, the limit set in the CEO console. Raise the limit there, or move them off another project first.`,
    };
  }

  await deps.repo.addMember(projectId, agentId);
  await deps.activity(projectId, bot?.id ?? null, "member_added", `${agent.name} joined ${project.name} as staff.`);
  return { ok: true, data: { load: current + 1, changed: true } };
}

/** Remove a team member while keeping the project's lead in the dedicated lead field. */
export async function removeProjectMember(
  projectId: number, agentId: number, deps: MembershipDeps,
): Promise<ActionResult<{ changed: boolean }>> {
  const { role, bot, workspace } = await deps.context();
  const rule = canAssignStaff(role);
  if (!rule.ok) return { ok: false, error: rule.error ?? "Your role cannot staff projects." };
  const project = workspace.projects.find((entry) => entry.id === projectId);
  if (!project) return { ok: false, error: "That project is no longer on the board." };
  if (project.archivedAt) return { ok: false, error: "Restore the project before changing its staff." };
  if (project.leadId === agentId) return { ok: false, error: "Change the project lead before removing them from the team." };
  if (!project.memberIds.includes(agentId)) return { ok: true, data: { changed: false } };

  await deps.repo.removeMember(projectId, agentId);
  await deps.activity(projectId, bot?.id ?? null, "member_removed", `${nameOfAgent(workspace, agentId)} left ${project.name}.`);
  return { ok: true, data: { changed: true } };
}
