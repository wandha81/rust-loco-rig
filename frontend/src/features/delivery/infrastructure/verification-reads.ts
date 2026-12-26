import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { verificationLinks, verificationSnapshots, verificationSnapshotRuns } from "@/platform/db/schema/index";
import type { VerificationExecutor } from "@/features/retrieval";
import type { VerificationLinkDTO, VerificationSnapshotDTO } from "../application/verification-dto";
import type { VerificationVerdict } from "../domain/verification";

/**
 * Verification read models: newest snapshot per link, runs attached.
 * Extracted from `lib/data.ts` (WP6 slice 6i); `verificationSummary` had no
 * remaining callers and was retired with the source module.
 */

/** Newest snapshot per link ("latest" = MAX(fetched_at, id)), capped and marked partial. */
export async function verificationForProject(projectId: number): Promise<{ links: VerificationLinkDTO[] }> {
  const [links, snapshots, runs] = await Promise.all([
    db.select().from(verificationLinks).where(eq(verificationLinks.projectId, projectId)).orderBy(asc(verificationLinks.createdAt)),
    db.select().from(verificationSnapshots).orderBy(desc(verificationSnapshots.fetchedAt), desc(verificationSnapshots.id)),
    db.select().from(verificationSnapshotRuns).orderBy(asc(verificationSnapshotRuns.id)),
  ]);

  const runsBySnapshot = new Map<number, (typeof runs)[number][]>();
  for (const run of runs) {
    const list = runsBySnapshot.get(run.snapshotId) ?? [];
    list.push(run);
    runsBySnapshot.set(run.snapshotId, list);
  }

  const linkById = new Map(
    links.map((link) => [link.id, { ...link, snapshot: null as VerificationSnapshotDTO | null }]),
  );
  const emitted = new Set<number>();
  for (const snap of snapshots) {
    const link = linkById.get(snap.linkId);
    if (!link || emitted.has(snap.linkId)) continue;
    emitted.add(snap.linkId);
    link.snapshot = toVerificationSnapshotDTO(snap, runsBySnapshot.get(snap.id) ?? []);
  }
  return { links: [...linkById.values()] };
}

function toVerificationSnapshotDTO(snap: typeof verificationSnapshots.$inferSelect, runs: (typeof verificationSnapshotRuns.$inferSelect)[]): VerificationSnapshotDTO {
  const truncated = snap.truncatedJson as { workflows: boolean; runs: boolean; runsOmitted: number } | null;
  return {
    id: snap.id,
    linkId: snap.linkId,
    fetchedAt: snap.fetchedAt.toISOString(),
    digest: snap.evidenceDigest,
    verdict: snap.verdict as VerificationVerdict,
    verdictMethod: snap.verdictMethod,
    partial: Boolean(truncated?.workflows || truncated?.runs),
    truncated: {
      workflows: Boolean(truncated?.workflows),
      runs: Boolean(truncated?.runs),
      runsOmitted: Number(truncated?.runsOmitted ?? 0),
    },
    runs: runs.map((run) => ({
      ref: run.runRef,
      workflowRef: run.workflowRef,
      executor: run.executor as VerificationExecutor,
      statusCounts: run.statusCountsJson as { passed: number; failed: number; warning: number; needsReview: number; skipped: number; error: number },
      runVerdict: run.runVerdict,
      startedAt: run.startedAt ? new Date(run.startedAt).toISOString() : null,
      finishedAt: run.finishedAt ? new Date(run.finishedAt).toISOString() : null,
    })),
    coverage: snap.coverageJson as { requirementDocs: number; requirements: number; cases: number; casesTraced: number; workflows: number; workflowsRun: number },
    target: { ref: snap.targetRef, name: snap.targetName, surface: snap.targetSurface },
  };
}

