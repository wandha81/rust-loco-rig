/**
 * Shared wire types for the human-in-the-loop inbox.
 *
 * The acting CEO sees one queue for every durable decision that is waiting on a human:
 * supervisor meetings that paused for confirmation, and harness tool requests that are
 * waiting for approve/reject. The same shapes are returned by `/api/hitl/pending` and
 * consumed by the in-page dialog, so the server and client never drift.
 *
 * Nothing here is server-only: the client dialog imports these types directly.
 */

export type HitlMeetingSubject = { key: string; label: string };

export interface HitlMeetingItem {
  kind: "meeting";
  /** Stable runtime id (the meeting run id). */
  id: string;
  createdAt: string;
  expiresAt: string | null;
  title: string;
  subtitle: string;
  detail: string;
  callerName: string;
  meetingKind: string;
  place: string;
  participantCount: number;
  subjects: HitlMeetingSubject[];
}

export interface HitlToolItem {
  kind: "tool";
  /** Stable runtime id (the tool request id). */
  id: string;
  createdAt: string;
  expiresAt: string | null;
  title: string;
  subtitle: string;
  detail: string;
  argumentKeys: string[];
  challengeIssued: boolean;
}

export type HitlItem = HitlMeetingItem | HitlToolItem;

export interface HitlPendingResponse {
  ok: true;
  /** Decisions are refused in demo mode, so the queue is deliberately empty there. */
  demo: boolean;
  /** Freshly minted server-signed token for the decision POSTs. Empty when unconfigured. */
  csrfToken: string;
  items: HitlItem[];
}

export interface HitlErrorResponse {
  ok: false;
  error: string;
}

export type HitlFetchResult = HitlPendingResponse | HitlErrorResponse;

export function isHitlPendingResponse(value: unknown): value is HitlPendingResponse {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return record.ok === true && Array.isArray(record.items) && typeof record.csrfToken === "string";
}
