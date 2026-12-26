import type { ActionResult } from "@/shared/result";

export type PhaseReportPrincipal =
  | { mode: "session"; session: { userId: number; agent: { id: number } } }
  | { mode: "demo" };

export interface PhaseReportArtifact {
  kind: "review" | "report";
  summary: string;
  body: string;
  source: "model" | "local";
  sourceLabel: string;
}

export type PhaseReportPhase = "planning" | "analysis" | "design" | "coding" | "testing" | "deployment" | "maintenance";

export interface PhaseReportRecord {
  id: number;
  projectId: number;
  phase: PhaseReportPhase;
  kind: "review" | "report";
  summary: string;
  body: string;
  source: "model" | "local";
  sourceLabel: string;
  authorId: number | null;
  createdAt: string;
}

export interface PhaseReportDeps {
  context(projectId: number): Promise<{
    bot: { id: number; name: string } | null;
    projectState: "missing" | "archived" | "active";
    generate(input: {
      phase: string;
      authorId: number | null;
      runPrincipal: { userId: number; agentId: number } | null;
    }): Promise<{ review: PhaseReportArtifact; report: PhaseReportArtifact }>;
  }>;
  write(input: {
    projectId: number;
    phase: string;
    actorId: number | null;
    actorName: string;
    artifacts: { review: PhaseReportArtifact; report: PhaseReportArtifact };
  }): Promise<{ review: PhaseReportRecord; report: PhaseReportRecord }>;
}

/** Generate and persist the existing pair of phase documents for an active board project. */
export async function generateProjectPhaseReports(
  projectId: number,
  phase: string,
  principal: PhaseReportPrincipal,
  deps: PhaseReportDeps,
): Promise<ActionResult<{ review: PhaseReportRecord; report: PhaseReportRecord }>> {
  const { bot, projectState, generate } = await deps.context(projectId);
  if (projectState === "missing") return { ok: false, error: "That project is no longer on the board." };
  if (projectState === "archived") return { ok: false, error: "Restore the project before writing a phase report." };

  const artifacts = await generate({
    phase,
    authorId: bot?.id ?? null,
    runPrincipal: principal.mode === "session"
      ? { userId: principal.session.userId, agentId: principal.session.agent.id }
      : null,
  });
  const written = await deps.write({
    projectId,
    phase,
    actorId: bot?.id ?? null,
    actorName: bot?.name ?? "",
    artifacts,
  });
  return { ok: true, data: written };
}
