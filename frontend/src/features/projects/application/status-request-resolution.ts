import type { ActionResult } from "@/shared/result";
import { canUpdateProjectStatus, type ActingRole } from "../domain/project-policy";
import type { LogProjectActivity } from "./activity";

interface StatusRequestRecord {
  id: number;
  projectId: number;
  status: string;
}

export interface StatusRequestResolutionDeps {
  context(): Promise<{
    role: ActingRole;
    bot: { id: number; name: string } | null;
  }>;
  repo: {
    find(id: number): Promise<StatusRequestRecord | undefined>;
    resolve(input: {
      id: number;
      outcome: "done" | "cancelled";
      resolvedAt: Date;
      resolvedById: number | null;
      resolvedByName: string;
    }): Promise<void>;
  };
  activity: LogProjectActivity;
  now(): Date;
}

/** Close an open status request after IT Management has refreshed or cancelled it. */
export async function resolveProjectStatusRequest(
  id: number, outcome: "done" | "cancelled", deps: StatusRequestResolutionDeps,
): Promise<ActionResult<null>> {
  const { role, bot } = await deps.context();
  const rule = canUpdateProjectStatus(role);
  if (!rule.ok) return { ok: false, error: rule.error ?? "Your role cannot close a status request." };

  const row = await deps.repo.find(id);
  if (!row) return { ok: false, error: "That status request no longer exists." };
  if (row.status !== "open") return { ok: false, error: "That status request is already closed." };

  await deps.repo.resolve({
    id,
    outcome,
    resolvedAt: deps.now(),
    resolvedById: bot?.id ?? null,
    resolvedByName: bot?.name ?? "",
  });
  await deps.activity(
    row.projectId,
    bot?.id ?? null,
    "status_request_resolved",
    outcome === "done" ? "Status request completed by IT Management." : "Status request cancelled by IT Management.",
  );
  return { ok: true, data: null };
}
