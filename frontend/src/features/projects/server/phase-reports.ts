import "server-only";
import { z } from "zod";
import type { staffAccess } from "@/features/identity";
import { actingContext } from "./acting-context";
import { scrumReadRepository } from "../infrastructure/scrum-read-model";
import { contextPromptBlock } from "@/features/knowledge";
import { generatePhaseArtifacts } from "@/features/delivery/server/phase-report-actions";
import { defineAction } from "@/platform/actions/define-action";
import { isSdlcPhaseKey, type SdlcPhaseKey } from "@/shared/sdlc";
import type { PhaseReportRecord } from "../application/phase-reports";
import { generateProjectPhaseReports, type PhaseReportDeps } from "../application/phase-reports";
import { phaseReportRepository } from "../infrastructure/phase-reports";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.projects.server.phase-reports");
type Principal = Extract<Awaited<ReturnType<typeof staffAccess>>, { ok: true }> extends { data: infer Value } ? Value : never;

const input = z.object({
  projectId: z.number().refine(Number.isInteger),
  phase: z.custom<SdlcPhaseKey>(isSdlcPhaseKey),
});

const deps: PhaseReportDeps = {
  async context(projectId) {
    const { bot } = await actingContext();
    const readModel = await scrumReadRepository.load(projectId, {
      includeArchived: true,
      additionalModelAgentIds: bot ? [bot.id] : [],
    });
    const project = readModel?.project;
    const workspace = readModel ? {
      agents: readModel.agents,
      models: readModel.models,
      requestOptions: { defaultUserAgent: readModel.defaultUserAgent },
    } : null;
    const author = readModel?.agents.find((agent) => agent.id === bot?.id);
    const contextBlock = readModel ? contextPromptBlock({
      shared: readModel.sharedNotes,
      documents: readModel.contexts,
      rank: author?.rank ?? "staff",
    }).slice(0, 3000) : "";
    return {
      bot,
      projectState: !project ? "missing" : project.archivedAt ? "archived" : "active",
      generate: ({ phase, authorId, runPrincipal }) => {
        if (!project || !workspace) throw new Error("Phase report project context disappeared.");
        return generatePhaseArtifacts({
          project,
          workspace,
          phase: phase as SdlcPhaseKey,
          authorId,
          runPrincipal,
          contextBlock,
        });
      },
    };
  },
  write: phaseReportRepository.write,
};

export function phaseReportsHandler(access: typeof staffAccess) {
  return defineAction<Principal, z.infer<typeof input>, { review: PhaseReportRecord; report: PhaseReportRecord }>({
    access,
    input,
    invalid: "Unknown project or phase.",
    run: ({ projectId, phase }, principal) => generateProjectPhaseReports(projectId, phase, principal, deps),
    revalidate: [["/dashboard"]],
    unexpected(error) {
      log.error("generateprojectphasereports_failed", { error: error });
      return { ok: false, error: "The phase review and report could not be generated. Please try again." };
    },
  });
}
