import "server-only";
import { and, eq, lte } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { withSqliteBusyRetry } from "@/platform/db/retry-sqlite";
import { withLegacyTransactionLock } from "@/features/approvals/infrastructure/legacy-transaction-lock";
import type { RemoteExecutionJobDTO } from "../domain/approval-dto";
import { toDTO } from "./execution-dto";
import { createRemoteExecutionRecoveryUseCase } from "../application/expire";

type RecoveryCandidate = {
  id: number;
  claimId: string | null;
  actorId: number | null;
  actorName: string;
};

/** List queued/running jobs for an actor or project. */
export async function listExecutionJobs({
  projectId,
  actorId,
}: {
  projectId?: number | null;
  actorId?: number | null;
}): Promise<RemoteExecutionJobDTO[]> {
  const rows = await db.select().from(s.remoteExecutionJobs).orderBy(s.remoteExecutionJobs.createdAt);
  return rows
    .filter((row) => (projectId !== undefined ? row.projectId === projectId : true))
    .filter((row) => (actorId !== undefined ? row.actorId === actorId : true))
    .map(toDTO);
}

const recoverExpiredClaims = createRemoteExecutionRecoveryUseCase<RecoveryCandidate>({
  findExpired: (now, limit) => db
    .select({ id: s.remoteExecutionJobs.id, claimId: s.remoteExecutionJobs.claimId, actorId: s.remoteExecutionJobs.actorId, actorName: s.remoteExecutionJobs.actorName })
    .from(s.remoteExecutionJobs)
    .where(and(eq(s.remoteExecutionJobs.status, "running"), lte(s.remoteExecutionJobs.leaseExpiresAt, now)))
    .limit(limit),
  async failExpired(row, now) {
    return withSqliteBusyRetry(() => withLegacyTransactionLock(() => db.transaction(async (tx) => {
      const [failed] = await tx.update(s.remoteExecutionJobs)
        .set({ status: "failed", completedAt: now, error: "lease_expired", leaseExpiresAt: null })
        .where(and(eq(s.remoteExecutionJobs.id, row.id), eq(s.remoteExecutionJobs.status, "running"), lte(s.remoteExecutionJobs.leaseExpiresAt, now)))
        .returning({ id: s.remoteExecutionJobs.id });
      if (!failed) return false;
      await tx.insert(s.remoteExecutionEvents).values({
        remoteExecutionJobId: row.id, eventType: "lease_expired", claimId: row.claimId,
        actorId: row.actorId, actorName: row.actorName, reason: "lease_expired", createdAt: now,
      });
      return true;
    }, { behavior: "immediate" })));
  },
});

/** Explicit bounded recovery; it never schedules itself or re-dispatches the action. */
export async function reconcileExpiredRemoteJobClaims(now = new Date(), limit = 50): Promise<number> {
  return recoverExpiredClaims(now, limit);
}
