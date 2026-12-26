/**
 * Meeting-domain vocabulary: run lifecycle statuses and bounds, the HITL gate
 * contracts (interrupt/resume payloads, expiry), and the admission inputs.
 * Pure — no persistence, no provider calls; the durable queue lives in
 * `../infrastructure/runtime-store`.
 */
import { rankLevel, type DiscussionKind, type Rank } from "@/shared/rank";
import type { MeetingDraftSubject, MeetingLine } from "@/shared/meeting";

/**
 * Phase 0 of CR-meeting-supervisor-hitl: the gate, the HITL bounds and the interrupt contracts.
 *
 * Nothing here runs a graph or writes a row yet. The flags default off, so the current
 * `conveneMeeting` path is untouched and byte-identical until a later phase consumes these.
 *
 * Exact-literal convention, as everywhere else: only the string `true` enables a gate.
 */

/** Supervisor runtime gate. Mirrors `isDeepAgentCoreEnabled` without importing the LangGraph graph. */
export function deepAgentMeetingsEnabled(env: Readonly<Record<string, string | undefined>>): boolean {
  return env.DEEPAGENT_MEETINGS_ENABLED === "true" && env.DEEPAGENT_CORE_ENABLED === "true";
}

export const MEETING_HITL_DEFAULT_EXPIRY_HOURS = 24;
export const MEETING_HITL_MAX_EXPIRY_HOURS = 24 * 30;

/**
 * How long an interrupted meeting waits for a human before it is terminal. Configured in
 * `.env` (`MEETING_HITL_EXPIRY_HOURS`); invalid or out-of-range values fall back to the
 * default rather than extending a pending run silently.
 */
export function meetingHitlExpiryHours(env: Readonly<Record<string, string | undefined>>): number {
  const raw = (env.MEETING_HITL_EXPIRY_HOURS ?? "").trim();
  if (!raw) return MEETING_HITL_DEFAULT_EXPIRY_HOURS;
  const hours = Number(raw);
  if (!Number.isInteger(hours) || hours < 1 || hours > MEETING_HITL_MAX_EXPIRY_HOURS) {
    return MEETING_HITL_DEFAULT_EXPIRY_HOURS;
  }
  return hours;
}

export function meetingHitlExpiryMs(env: Readonly<Record<string, string | undefined>>): number {
  return meetingHitlExpiryHours(env) * 60 * 60 * 1000;
}

export function meetingHitlExpiresAt(env: Readonly<Record<string, string | undefined>>, now: Date = new Date()): Date {
  return new Date(now.getTime() + meetingHitlExpiryMs(env));
}

/** An unanswered interrupt is terminal after its window; it is never auto-approved. */
export function meetingHitlExpired(expiresAt: Date | string, now: number = Date.now()): boolean {
  const at = expiresAt instanceof Date ? expiresAt.getTime() : new Date(expiresAt).getTime();
  return !Number.isFinite(at) || at <= now;
}

export const MEETING_DEEP_DIVE_MAX_QUESTION = 600;
export const MEETING_STOP_REASON_MAX = 300;

export interface MeetingInterruptPayload {
  kind: "meeting_confirmation";
  runId: string;
  meeting: {
    kind: DiscussionKind;
    place: string;
    participantIds: number[];
    agenda: string;
  };
  draftTranscript: MeetingLine[];
  subjects: MeetingDraftSubject[];
  expiresAt: string;
}

export type MeetingResumePayload =
  | { action: "approve" }
  | { action: "deep_dive"; subjectKey: string; question: string }
  | { action: "stop"; reason?: string };

/**
 * Validate a resume payload from the UI. Returns null on anything malformed so the caller
 * refuses instead of guessing; the subject key is checked against the interrupted draft by
 * the graph, not here.
 */
export function parseMeetingResumePayload(raw: unknown): MeetingResumePayload | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (value.action === "approve") return { action: "approve" };
  if (value.action === "stop") {
    const reason = typeof value.reason === "string" ? value.reason.trim().slice(0, MEETING_STOP_REASON_MAX) : "";
    return reason ? { action: "stop", reason } : { action: "stop" };
  }
  if (value.action === "deep_dive") {
    const subjectKey = typeof value.subjectKey === "string" ? value.subjectKey.trim() : "";
    const question = typeof value.question === "string" ? value.question.trim() : "";
    if (!subjectKey || subjectKey.length > 80) return null;
    if (!question || question.length > MEETING_DEEP_DIVE_MAX_QUESTION) return null;
    return { action: "deep_dive", subjectKey, question };
  }
  return null;
}

export type MeetingRunStatus = "queued" | "running" | "awaiting_human" | "approved" | "rejected" | "expired" | "failed";

/** Statuses in display order, used by the queue filters and the counts summary. */
export const MEETING_RUN_STATUSES = [
  "queued",
  "running",
  "awaiting_human",
  "approved",
  "rejected",
  "expired",
  "failed",
] as const satisfies readonly MeetingRunStatus[];

export const MEETING_RUN_LEASE_MS = 5 * 60_000;
export const MEETING_RUN_MAX_ATTEMPTS = 3;

export interface AdmitMeetingRunInput {
  callerId: number | null;
  callerName: string;
  kind: string;
  place: string;
  agenda: string;
  participantIds: number[];
  expiresAt?: Date;
}

export interface AdmittedMeetingRun {
  id: number;
  runId: string;
  threadId: string;
  expiresAt: Date;
}

export type QueueResumeResult =
  | { ok: true }
  | { ok: false; code: "not_found" | "not_awaiting" | "expired" };

/** The most invited bots in one meeting, so a transcript stays readable and a provider call stays small. */
export const MAX_INVITEES = 8;

/** The slice of a roster entry `teamOf` reads: identity, organisation unit, tier, and rank. */
export interface MeetingTeamMember {
  id: number;
  department: string;
  tier: string;
  rank: Rank;
}

/**
 * The bots that make up the caller's team: same organisation and junior to the caller.
 * Front-of-house bots (concierge, security) are never pulled into a meeting.
 */
export function teamOf<T extends MeetingTeamMember>(ws: { agents: readonly T[] }, caller: T): T[] {
  return ws.agents.filter(
    (a) =>
      a.id !== caller.id &&
      a.department === caller.department &&
      a.tier !== "concierge" &&
      a.tier !== "security" &&
      rankLevel(a.rank) > rankLevel(caller.rank),
  );
}
