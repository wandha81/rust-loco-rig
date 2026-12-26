import "server-only";
import {db} from "@/platform/db/client";
import { auditArchiveMarks, auditRuns } from "@/platform/db/schema/index";
import { collectRetentionCandidates, getRetentionDays, isMarkFreeTrail, retentionCutoff, saveRetentionDays } from "./retention-store";
import type { RetentionTrail } from "./retention-store";
import { archiveAiCallsBefore } from "@/features/telemetry";
import { OPERATOR_ALLOWED_RANKS } from "@/platform/auth/ceo";
import { getStoredOperator, operatorResolutionError } from "@/features/identity";
import { agentRosterRepository } from "@/features/agents";
import type { AgentRosterDTO } from "@/features/agents";

/** The existing retention helpers, bound where they already live; no rule is duplicated here. */
export const retentionRepository = {
  workspace: async () => ({ agents: await agentRosterRepository.listRoster() }),
  operator: (workspace: { agents: readonly AgentRosterDTO[] }) => getStoredOperator(workspace, OPERATOR_ALLOWED_RANKS),
  operatorError: operatorResolutionError,
  currentWindow: getRetentionDays,
  saveWindow: saveRetentionDays,
  cutoff: retentionCutoff,
  candidates: (cutoff: Date) => collectRetentionCandidates(cutoff),
  isMarkFree: (source: string) => isMarkFreeTrail(source as RetentionTrail),
  archiveTelemetry: archiveAiCallsBefore,
  async recordWindow(input: { windowDays: number; cutoffAt: Date; actorId: number; actorName: string }): Promise<void> {
    await db.insert(auditRuns).values({
      kind: "window",
      windowDays: input.windowDays,
      cutoffAt: input.cutoffAt,
      rowCount: 0,
      actorId: input.actorId,
      actorName: input.actorName,
    });
  },
  async recordArchive(input: {
    windowDays: number;
    cutoffAt: Date;
    rowCount: number;
    actorId: number;
    actorName: string;
    marks: { source: string; sourceId: number }[];
  }): Promise<number> {
    return db.transaction(async (tx) => {
      const [run] = await tx
        .insert(auditRuns)
        .values({
          kind: "archive",
          windowDays: input.windowDays,
          cutoffAt: input.cutoffAt,
          rowCount: input.rowCount,
          actorId: input.actorId,
          actorName: input.actorName,
        })
        .returning({ id: auditRuns.id });

      const rows = input.marks.map(({ source, sourceId }) => ({ runId: run.id, source, sourceId }));
      for (let index = 0; index < rows.length; index += 100) {
        await tx.insert(auditArchiveMarks).values(rows.slice(index, index + 100)).onConflictDoNothing();
      }
      return run.id;
    });
  },
};
