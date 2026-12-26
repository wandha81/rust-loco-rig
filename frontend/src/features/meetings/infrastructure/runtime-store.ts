import "server-only";
import { and, asc, desc, eq, inArray, lt, lte, or, sql } from "drizzle-orm";
import {db} from "@/platform/db/client";
import { meetingRuns } from "@/platform/db/schema/index";
import type { MeetingLine } from "@/shared/meeting";
import { meetingHitlExpiresAt, MEETING_RUN_STATUSES, MEETING_RUN_LEASE_MS, type MeetingResumePayload, type MeetingRunStatus, type AdmitMeetingRunInput, type AdmittedMeetingRun, type QueueResumeResult } from "@/features/meetings/domain/meeting";
import { envSnapshot } from "@/platform/config/env";

/**
 * Durable lifecycle for supervisor-driven meeting runs.
 *
 * A run is a row in `meeting_runs` plus a LangGraph checkpoint thread. The worker claims a
 * queued run with a lease, runs or resumes the graph, and records the outcome. A draft never
 * becomes a `meetings` row until a human approves it.
 */

export type MeetingRunRow = typeof meetingRuns.$inferSelect;

/** Statuses in display order, used by the queue filters and the counts summary. */
export async function admitMeetingRun(input: AdmitMeetingRunInput): Promise<AdmittedMeetingRun> {
  const runId = crypto.randomUUID();
  const threadId = `meeting-${runId}`;
  const expiresAt = input.expiresAt ?? meetingHitlExpiresAt(envSnapshot());
  const [row] = await db
    .insert(meetingRuns)
    .values({
      runId,
      threadId,
      status: "queued",
      callerId: input.callerId,
      callerName: input.callerName.slice(0, 160),
      kind: input.kind,
      place: input.place,
      agenda: input.agenda,
      participantIds: [...new Set(input.participantIds)].filter((id) => Number.isSafeInteger(id) && id > 0),
      expiresAt,
    })
    .returning({ id: meetingRuns.id, runId: meetingRuns.runId, threadId: meetingRuns.threadId, expiresAt: meetingRuns.expiresAt });
  return row;
}

export async function getMeetingRunByRunId(runId: string): Promise<MeetingRunRow | null> {
  const [row] = await db.select().from(meetingRuns).where(eq(meetingRuns.runId, runId)).limit(1);
  return row ?? null;
}

export async function getMeetingRunById(id: number): Promise<MeetingRunRow | null> {
  const [row] = await db.select().from(meetingRuns).where(eq(meetingRuns.id, id)).limit(1);
  return row ?? null;
}

/**
 * The approved run behind each committed meeting, for cross-linking history pages to the
 * run's read-only transcript. Meetings that were not produced by a durable run are absent.
 */
export async function approvedRunIdsByMeetingIds(meetingIds: number[]): Promise<Map<number, string>> {
  if (meetingIds.length === 0) return new Map();
  const rows = await db
    .select({ meetingId: meetingRuns.meetingId, runId: meetingRuns.runId })
    .from(meetingRuns)
    .where(and(inArray(meetingRuns.meetingId, meetingIds), eq(meetingRuns.status, "approved")));
  return new Map(
    rows
      .filter((row): row is { meetingId: number; runId: string } => row.meetingId !== null)
      .map((row) => [row.meetingId, row.runId]),
  );
}

/** Drafts waiting for a human, newest first. */
export async function listAwaitingMeetingRuns(limit = 20): Promise<MeetingRunRow[]> {
  return db
    .select()
    .from(meetingRuns)
    .where(eq(meetingRuns.status, "awaiting_human"))
    .orderBy(asc(meetingRuns.createdAt))
    .limit(Math.min(Math.max(limit, 1), 50));
}

/** Recent runs for the management page, newest first, optionally filtered by status. */
export async function listMeetingRuns(input: { status?: MeetingRunStatus; limit?: number } = {}): Promise<MeetingRunRow[]> {
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);
  const query = db.select().from(meetingRuns);
  const filtered = input.status ? query.where(eq(meetingRuns.status, input.status)) : query;
  return filtered.orderBy(desc(meetingRuns.createdAt), desc(meetingRuns.id)).limit(limit);
}

/** Per-status totals across every run, for the queue summary. */
export async function meetingRunStatusCounts(): Promise<Record<MeetingRunStatus, number>> {
  const rows = await db
    .select({ status: meetingRuns.status, count: sql<number>`count(*)` })
    .from(meetingRuns)
    .groupBy(meetingRuns.status);
  const counts = Object.fromEntries(MEETING_RUN_STATUSES.map((status) => [status, 0])) as Record<MeetingRunStatus, number>;
  for (const row of rows) counts[row.status] = Number(row.count);
  return counts;
}

/**
 * Claim the oldest queued run, or a running run whose lease expired. The CAS keeps two
 * workers from ever processing the same run.
 */
export async function claimNextMeetingRun(claimId: string, now: Date = new Date()): Promise<MeetingRunRow | null> {
  if (!claimId) throw new TypeError("A claim id is required.");
  const leaseCutoff = new Date(now.getTime() - MEETING_RUN_LEASE_MS);
  const claimable = or(
    eq(meetingRuns.status, "queued"),
    and(eq(meetingRuns.status, "running"), lte(meetingRuns.claimedAt, leaseCutoff)),
  );
  return db.transaction(async (tx) => {
    const [candidate] = await tx
      .select({ id: meetingRuns.id })
      .from(meetingRuns)
      .where(claimable)
      .orderBy(asc(meetingRuns.createdAt), asc(meetingRuns.id))
      .limit(1);
    if (!candidate) return null;
    const [claimed] = await tx
      .update(meetingRuns)
      .set({
        status: "running",
        claimId,
        claimedAt: now,
        updatedAt: now,
        attempts: sql`${meetingRuns.attempts} + 1`,
      })
      .where(and(eq(meetingRuns.id, candidate.id), claimable))
      .returning();
    return claimed ?? null;
  });
}

export async function markMeetingRunAwaitingHuman(input: {
  id: number;
  claimId: string;
  draftTranscript: MeetingLine[];
  subjects: { key: string; label: string; raisedByAgentId: number }[];
  expiresAt: Date;
}): Promise<boolean> {
  const changed = await db
    .update(meetingRuns)
    .set({
      status: "awaiting_human",
      draftTranscript: input.draftTranscript,
      subjects: input.subjects,
      pendingResume: null,
      expiresAt: input.expiresAt,
      claimId: null,
      claimedAt: null,
      updatedAt: new Date(),
    })
    .where(and(eq(meetingRuns.id, input.id), eq(meetingRuns.status, "running"), eq(meetingRuns.claimId, input.claimId)))
    .returning({ id: meetingRuns.id });
  return changed.length > 0;
}


/**
 * Record a human decision and hand the run back to the worker. It does not run the graph:
 * the worker owns execution, so a request never blocks on model calls.
 */
export async function queueMeetingResume(runId: string, resume: MeetingResumePayload, now: Date = new Date()): Promise<QueueResumeResult> {
  const row = await getMeetingRunByRunId(runId);
  if (!row) return { ok: false, code: "not_found" };
  if (row.status !== "awaiting_human") return { ok: false, code: "not_awaiting" };
  if (row.expiresAt.getTime() <= now.getTime()) {
    await expireMeetingRun(row.id, now);
    return { ok: false, code: "expired" };
  }
  const changed = await db
    .update(meetingRuns)
    .set({ status: "queued", pendingResume: resume, updatedAt: now })
    .where(and(eq(meetingRuns.id, row.id), eq(meetingRuns.status, "awaiting_human")))
    .returning({ id: meetingRuns.id });
  return changed.length ? { ok: true } : { ok: false, code: "not_awaiting" };
}

export async function completeMeetingRun(input: {
  id: number;
  claimId: string;
  status: "approved" | "rejected" | "expired" | "failed";
  meetingId?: number | null;
  stopReason?: string | null;
  draftTranscript?: MeetingLine[];
  now?: Date;
}): Promise<boolean> {
  const now = input.now ?? new Date();
  const changed = await db
    .update(meetingRuns)
    .set({
      status: input.status,
      ...(input.meetingId !== undefined ? { meetingId: input.meetingId } : {}),
      ...(input.stopReason !== undefined ? { stopReason: input.stopReason?.slice(0, 300) ?? null } : {}),
      ...(input.draftTranscript ? { draftTranscript: input.draftTranscript } : {}),
      claimId: null,
      claimedAt: null,
      completedAt: now,
      updatedAt: now,
    })
    .where(and(eq(meetingRuns.id, input.id), eq(meetingRuns.status, "running"), eq(meetingRuns.claimId, input.claimId)))
    .returning({ id: meetingRuns.id });
  return changed.length > 0;
}

/** A resume that never reached a worker is not revived after its window. */
export async function expireMeetingRun(id: number, now: Date = new Date()): Promise<boolean> {
  const changed = await db
    .update(meetingRuns)
    .set({ status: "expired", pendingResume: null, completedAt: now, updatedAt: now })
    .where(and(
      eq(meetingRuns.id, id),
      or(eq(meetingRuns.status, "awaiting_human"), eq(meetingRuns.status, "queued")),
      lte(meetingRuns.expiresAt, now),
    ))
    .returning({ id: meetingRuns.id });
  return changed.length > 0;
}

/**
 * Delete terminal run rows older than the audit retention window.
 *
 * Runs are diagnostic: the held or rejected outcome is preserved in `meetings` (or the run's
 * own terminal row up to this point), so pruning old finished rows loses no governance record.
 * Pending, awaiting and running rows are never touched. Returns how many were removed.
 */
export async function pruneTerminalMeetingRuns(now: Date = new Date()): Promise<number> {
  const { getRetentionDays, retentionCutoff, RETENTION_RUN_CAP } = await import("@/features/audit/server/retention-actions");
  const cutoff = retentionCutoff(await getRetentionDays(), now);
  if (!cutoff) return 0;
  const rows = await db
    .select({ id: meetingRuns.id })
    .from(meetingRuns)
    .where(and(
      inArray(meetingRuns.status, ["approved", "rejected", "expired", "failed"]),
      lt(meetingRuns.createdAt, cutoff),
    ))
    .limit(RETENTION_RUN_CAP);
  if (!rows.length) return 0;
  await db.delete(meetingRuns).where(inArray(meetingRuns.id, rows.map((row) => row.id)));
  return rows.length;
}

export async function expireStaleMeetingRuns(now: Date = new Date()): Promise<number> {
  const changed = await db
    .update(meetingRuns)
    .set({ status: "expired", pendingResume: null, completedAt: now, updatedAt: now })
    .where(and(
      or(eq(meetingRuns.status, "awaiting_human"), eq(meetingRuns.status, "queued")),
      lte(meetingRuns.expiresAt, now),
    ))
    .returning({ id: meetingRuns.id });
  return changed.length;
}
