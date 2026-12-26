import "server-only";
import { listAwaitingMeetingRuns } from "@/features/meetings/server/pending-actions";
import { listPendingApprovals } from "@/features/approvals/infrastructure/ingress/session";
import type { HitlItem, HitlMeetingItem, HitlToolItem } from "../domain/hitl";

/**
 * Collect every durable decision that is currently waiting on a human.
 *
 * The queue is intentionally read-only: it only projects rows that already exist, and a
 * decision still goes through the feature's own CSRF-guarded POST endpoint. A failed source
 * is skipped rather than failing the whole queue, so one broken surface cannot hide the
 * other pending work.
 */
export async function listPendingHitlItems(): Promise<HitlItem[]> {
  const [meetings, tools] = await Promise.all([
    listAwaitingMeetingRuns(20).catch(() => []),
    listPendingApprovals(20).catch(() => []),
  ]);

  const meetingItems: HitlMeetingItem[] = meetings.map((run) => ({
    kind: "meeting",
    id: run.runId,
    createdAt: run.createdAt.toISOString(),
    expiresAt: run.expiresAt ? run.expiresAt.toISOString() : null,
    title: `${run.callerName || "Unknown caller"} · ${meetingKindLabel(run.kind)}`,
    subtitle: `Meeting confirmation · ${run.participantIds.length} participant${run.participantIds.length === 1 ? "" : "s"}`,
    detail: run.agenda,
    callerName: run.callerName,
    meetingKind: run.kind,
    place: run.place,
    participantCount: run.participantIds.length,
    subjects: run.subjects.map((subject) => ({ key: subject.key, label: subject.label })),
  }));

  const toolItems: HitlToolItem[] = tools.map((row) => ({
    kind: "tool",
    id: row.requestId,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    title: `${row.toolName} v${row.toolVersion}`,
    subtitle: `Tool approval · requested by ${row.principalName || "System"}`,
    detail: row.argumentKeys.length
      ? `Arguments: ${row.argumentKeys.join(", ")}`
      : "No arguments were bound to this request.",
    argumentKeys: row.argumentKeys,
    challengeIssued: row.challengeIssued,
  }));

  return [...meetingItems, ...toolItems].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

function meetingKindLabel(kind: string): string {
  switch (kind) {
    case "smallTalk":
      return "Small talk";
    case "summon":
      return "Urgent meeting";
    case "discussion":
      return "Discussion";
    default:
      return kind;
  }
}
