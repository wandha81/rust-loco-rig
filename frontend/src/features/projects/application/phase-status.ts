import type { ActionResult } from "@/shared/result";
import { canUpdateProjectStatus, type ActingRole } from "../domain/project-policy";

export type PhaseAccess =
  | { mode: "session"; session: { userId: number; username: string; agent: { id: number } } }
  | { mode: "demo" };

interface PhaseProject {
  id: number;
  code: string;
  name: string;
  leadId: number | null;
  memberIds: number[];
  archivedAt: string | null;
}

export interface PhaseStatusDeps {
  context(): Promise<{
    role: ActingRole;
    bot: { id: number; name: string } | null;
    workspace: { projects: PhaseProject[] };
  }>;
  gatesEnabled(): boolean;
  phaseName(phase: string): string;
  nextPhaseName(phase: string): string | null;
  write(input: {
    projectId: number;
    phase: string;
    status: string;
    actorId: number | null;
    actorName: string;
    gate?: { kind: "staff-session"; userId: number; agentId: number; username: string; actingRole: ActingRole };
  }): Promise<{ id: number }>;
  notify(input: {
    workspace: unknown;
    project: Pick<PhaseProject, "id" | "code" | "name" | "leadId" | "memberIds">;
    phaseId: number;
    phaseName: string;
    nextPhaseName: string | null;
  }): Promise<unknown>;
}

/** Move one SDLC phase through the existing transactional writer and gate boundary. */
export async function setProjectPhaseStatus(
  projectId: number, phase: string, status: string, access: PhaseAccess, deps: PhaseStatusDeps,
): Promise<ActionResult<null>> {
  const { role, bot, workspace } = await deps.context();
  const rule = canUpdateProjectStatus(role);
  if (!rule.ok) return { ok: false, error: rule.error ?? "Your role cannot update the project status." };
  const project = workspace.projects.find((entry) => entry.id === projectId);
  if (!project) return { ok: false, error: "That project is no longer on the board." };
  if (project.archivedAt) return { ok: false, error: "Restore the project before updating its status." };
  if (deps.gatesEnabled() && status === "completed" && access.mode !== "session") {
    return { ok: false, error: "An authenticated staff session is required to complete a gated phase." };
  }

  const writtenPhase = await deps.write({
    projectId,
    phase,
    status,
    actorId: bot?.id ?? null,
    actorName: bot?.name ?? "System",
    gate: access.mode === "session"
      ? {
          kind: "staff-session",
          userId: access.session.userId,
          agentId: access.session.agent.id,
          username: access.session.username,
          actingRole: role,
        }
      : undefined,
  });

  if (status === "completed") {
    try {
      await deps.notify({
        workspace,
        project,
        phaseId: writtenPhase.id,
        phaseName: deps.phaseName(phase),
        nextPhaseName: deps.nextPhaseName(phase),
      });
    } catch (notifyError) {
      console.error("gate-closed notification failed", notifyError);
    }
  }

  return { ok: true, data: null };
}
