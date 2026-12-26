import type { ManagementStyleKey } from "@/shared/management-style";
import type { ActionResult } from "@/shared/result";
import { canManageProject, isActiveProjectCodeConflict, normalizeProjectCode, projectLoadByAgent, type ActingRole, type ProjectKind, type ProjectPolicyDTO } from "../domain/project-policy";
import { nameOfAgent, type LogProjectActivity } from "./activity";

interface BoardProject {
  id: number;
  code: string;
  name: string;
  priorityLevel: number;
  kind: ProjectKind;
  leadId: number | null;
  memberIds: number[];
  archivedAt: string | null;
  managementStyle: ManagementStyleKey;
}

export interface PortfolioRepository {
  setArchivedAt(id: number, date: Date | null): Promise<void>;
  setStyle(id: number, style: ManagementStyleKey): Promise<void>;
}

export interface PortfolioDeps {
  context(): Promise<{
    role: ActingRole;
    bot: { id: number } | null;
    workspace: { agents: { id: number; name: string }[]; projects: BoardProject[]; projectPolicy: ProjectPolicyDTO };
  }>;
  repo: PortfolioRepository;
  activity: LogProjectActivity;
  now(): Date;
  stageCount(style: ManagementStyleKey): number;
  styleLabel(style: ManagementStyleKey): string;
}

/** Archive and restoration are updates; project rows and their history are retained. */
export async function archiveProject(id: number, restore: boolean, deps: PortfolioDeps): Promise<ActionResult> {
  const { role, bot, workspace } = await deps.context();
  const project = workspace.projects.find((entry) => entry.id === id);
  if (!project) return { ok: false, error: "That project is no longer on the board." };
  const rule = canManageProject(role, project);
  if (!rule.ok) return { ok: false, error: rule.error ?? "Your role cannot change this project." };
  if (restore && !project.archivedAt) return { ok: false, error: "That project is already on the board." };
  if (!restore && project.archivedAt) return { ok: false, error: "That project is already archived." };

  if (restore) {
    // Restoring makes the code active again; refuse if another live project now owns the
    // normalized code. The database partial unique index is the backstop for the race.
    const code = normalizeProjectCode(project.code);
    const clash = workspace.projects.find(
      (entry) => entry.id !== project.id && !entry.archivedAt && normalizeProjectCode(entry.code) === code,
    );
    if (clash) {
      return {
        ok: false,
        error: `Another active project already uses code ${clash.code}. Archive or rename that project before restoring this one.`,
      };
    }
    const load = projectLoadByAgent(workspace.projects);
    const max = workspace.projectPolicy.maxProjectsPerStaff;
    const people = [...new Set([project.leadId, ...project.memberIds].filter((person): person is number => person !== null))];
    const over = people.find((personId) => (load.get(personId) ?? 0) >= max);
    if (over !== undefined) {
      return {
        ok: false,
        error: `${nameOfAgent(workspace, over)} already carries ${max} projects. Raise the limit in the CEO console or unstaff them from another project first.`,
      };
    }
  }

  try {
    await deps.repo.setArchivedAt(id, restore ? null : deps.now());
  } catch (error) {
    // Concurrent activation claimed the same active code after the snapshot precheck.
    if (restore && isActiveProjectCodeConflict(error)) {
      return { ok: false, error: `Another active project now uses code ${project.code}. Archive or rename that project before restoring this one.` };
    }
    throw error;
  }
  await deps.activity(
    id, bot?.id ?? null, restore ? "restored" : "archived",
    restore ? `${project.name} returned to the active portfolio.` : `${project.name} was removed from the board and archived with its full history.`,
  );
  return { ok: true, data: null };
}

/** A style changes grouping only; the seven SDLC phases stay untouched. */
export async function setProjectManagementStyle(
  projectId: number, style: ManagementStyleKey, deps: PortfolioDeps,
): Promise<ActionResult<{ managementStyle: ManagementStyleKey; changed: boolean }>> {
  const { bot, workspace } = await deps.context();
  const project = workspace.projects.find(entry => entry.id === projectId);
  if (!project) return { ok: false, error: "That project is no longer on the board." };
  if (project.archivedAt) return { ok: false, error: "Restore the project before changing its delivery style." };
  if (project.managementStyle === style) return { ok: true, data: { managementStyle: style, changed: false } };
  await deps.repo.setStyle(projectId, style);
  await deps.activity(
    projectId, bot?.id ?? null, "style",
    `${project.name} now runs under ${deps.styleLabel(style)} — ${deps.stageCount(style)} stages over the same seven SDLC phases.`,
  );
  return { ok: true, data: { managementStyle: style, changed: true } };
}
