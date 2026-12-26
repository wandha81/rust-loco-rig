import "server-only";
import {db} from "@/platform/db/client";
import { projectActivity, projectReports } from "@/platform/db/schema/index";
import { isSdlcPhaseKey, phaseMeta, type SdlcPhaseKey } from "@/shared/sdlc";
import type { PhaseReportDeps } from "../application/phase-reports";
import type { PhaseReportDTO } from "../domain/project-dto";

export const toPhaseReport = (row: typeof projectReports.$inferSelect): PhaseReportDTO => ({
  id: row.id,
  projectId: row.projectId,
  phase: isSdlcPhaseKey(row.phase) ? row.phase : "planning",
  kind: row.kind === "report" ? "report" : "review",
  summary: row.summary,
  body: row.body,
  source: row.source === "model" ? "model" : "local",
  sourceLabel: row.sourceLabel,
  authorId: row.authorId,
  createdAt: row.createdAt.toISOString(),
});

export const phaseReportRepository: Pick<PhaseReportDeps, "write"> = {
  async write({ projectId, phase, actorId, actorName, artifacts }) {
    const inserted = await db.transaction(async (tx) => {
      const [review] = await tx.insert(projectReports).values({
        projectId,
        phase,
        kind: "review",
        summary: artifacts.review.summary,
        body: artifacts.review.body,
        source: artifacts.review.source,
        sourceLabel: artifacts.review.sourceLabel,
        authorId: actorId,
      }).returning();
      const [report] = await tx.insert(projectReports).values({
        projectId,
        phase,
        kind: "report",
        summary: artifacts.report.summary,
        body: artifacts.report.body,
        source: artifacts.report.source,
        sourceLabel: artifacts.report.sourceLabel,
        authorId: actorId,
      }).returning();
      await tx.insert(projectActivity).values({
        projectId,
        actorId,
        actorName,
        action: "report",
        detail: `${phaseMeta(phase as SdlcPhaseKey).name} review and report written by ${artifacts.review.source === "model" ? artifacts.review.sourceLabel : "the local assistant"}.`,
      });
      return { review, report };
    });
    return { review: toPhaseReport(inserted.review), report: toPhaseReport(inserted.report) };
  },
};
