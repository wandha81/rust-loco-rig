import type { ActionResult } from "@/shared/result";
import { canRequestStatusUpdate, statusRequestTargets, type ActingRole } from "../domain/project-policy";
import { nameOfAgent, type LogProjectActivity } from "./activity";

interface RequestProject {
  id: number;
  code: string;
  name: string;
  archivedAt: string | null;
}

interface RequestWorkspace {
  agents: RequestAgent[];
  projects: RequestProject[];
}

interface RequestAgent {
  id: number;
  name: string;
  tier: string;
  rank: import("@/shared/rank").Rank;
}

export interface StatusRequestDTO {
  id: number;
  projectId: number;
  note: string;
  status: "open" | "done" | "cancelled";
  requestedById: number | null;
  requestedByName: string;
  targetId: number | null;
  targetName: string;
  createdAt: string;
  resolvedAt: string | null;
  resolvedByName: string;
}

interface StatusRequestRow {
  id: number;
  projectId: number;
  note: string;
  requestedById: number | null;
  requestedByName: string;
  targetId: number | null;
  targetName: string;
  createdAt: Date;
}

export interface StatusRequestDeps {
  context(): Promise<{
    role: ActingRole;
    bot: { id: number; name: string } | null;
    workspace: RequestWorkspace;
  }>;
  repo: {
    create(input: {
      projectId: number;
      requestedById: number | null;
      requestedByName: string;
      targetId: number;
      targetName: string;
      note: string;
    }): Promise<StatusRequestRow>;
  };
  activity: LogProjectActivity;
  notify(input: {
    workspace: unknown;
    project: Pick<RequestProject, "id" | "code" | "name">;
    requestId: number;
    targetId: number;
    actorName: string;
    note: string;
  }): Promise<unknown>;
}

/** Ask an eligible manager to refresh an active project's SDLC status. */
export async function requestProjectStatusUpdate(
  projectId: number, targetId: number, note: string, deps: StatusRequestDeps,
): Promise<ActionResult<StatusRequestDTO>> {
  const { role, bot, workspace } = await deps.context();
  const rule = canRequestStatusUpdate(role);
  if (!rule.ok) return { ok: false, error: rule.error ?? "Your role cannot file a status request." };
  const project = workspace.projects.find((entry) => entry.id === projectId);
  if (!project) return { ok: false, error: "That project is no longer on the board." };
  if (project.archivedAt) return { ok: false, error: "Restore the project before asking for a status update." };

  const target = statusRequestTargets(workspace.agents, bot?.id ?? null).find((agent) => agent.id === targetId);
  if (!target) return { ok: false, error: "Choose a Manager, GM, VP or director to own the update." };

  const row = await deps.repo.create({
    projectId,
    requestedById: bot?.id ?? null,
    requestedByName: bot?.name ?? "",
    targetId: target.id,
    targetName: target.name,
    note,
  });
  await deps.activity(
    projectId,
    bot?.id ?? null,
    "status_request",
    `Asked ${target.name} to refresh the SDLC status${note ? `: ${note}` : "."}`,
  );
  await deps.notify({
    workspace,
    requestId: row.id,
    targetId: target.id,
    project,
    actorName: bot?.name ?? "The CTO",
    note,
  });

  return {
    ok: true,
    data: {
      id: row.id,
      projectId: row.projectId,
      note: row.note,
      status: "open",
      requestedById: row.requestedById,
      requestedByName: nameOfAgent(workspace, row.requestedById),
      targetId: row.targetId,
      targetName: target.name,
      createdAt: row.createdAt.toISOString(),
      resolvedAt: null,
      resolvedByName: "",
    },
  };
}
