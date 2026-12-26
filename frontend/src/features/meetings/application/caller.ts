/**
 * Who convenes a meeting, resolved on the server from the acting view.
 *
 * `OPERATOR_ALLOWED_RANKS` (`src/platform/auth/ceo.ts`) is deliberately **not** widened: it governs
 * the operator identity used for destructive actions. A meeting is a different question, and
 * since issue #12 it gets its own, narrower rule:
 *
 * - **CTO view** — the single live `rank === "cto"` bot convenes. With no such bot on the roster
 *   the owner-CEO convenes instead, and the result says so (`source: "owner_ceo"`) so the UI can
 *   explain it.
 * - **IT Management view** — the manager `actingBotFor("manager", …)` already resolves convenes
 *   (the same bot the rest of that view speaks as). Managers cannot pull peers; that is
 *   `checkInvite`'s job and it is unchanged.
 * - **No acting view** (`actingRole: null`, unauthenticated demo mode) — owner-CEO only, exactly
 *   as before this change. Demo mode must never become "convene as anyone".
 *
 * Failures are **refusals, never guesses**: two CTOs on the roster, a retired bot, a resolved
 * bot whose rank is outside `MEETING_CALLER_RANKS`, or a missing owner-CEO all produce
 * `ok: false` with a reason the server turns into copy. The caller id is not part of the input
 * at all, so no request field can choose who convenes.
 *
 * Pure — no Next imports, no database — and unit-tested in `tests/integration/meeting-caller.test.mjs`,
 * like `src/lib/project-handoff.ts`.
 */
import { isRank, rankLabel, type Rank } from "@/shared/rank";
import { actingBotFor, type ActingRole } from "@/features/projects";
import type { AgentRosterDTO } from "@/features/agents";

/**
 * The ranks that may convene a meeting when the caller comes from the acting view. CEO is
 * absent on purpose: the owner-CEO is the fallback identity (`source: "owner_ceo"`), not an
 * acting-role bot.
 */
export const MEETING_CALLER_RANKS = ["manager", "cto", "cfo", "coo"] as const;

export type MeetingCallerRank = (typeof MEETING_CALLER_RANKS)[number];

export const isMeetingCallerRank = (value: unknown): value is MeetingCallerRank =>
  typeof value === "string" && (MEETING_CALLER_RANKS as readonly string[]).includes(value);

/** Workspace rows normally omit retired bots; a caller may still supply one, so check it. */
export type MeetingCallerAgent = AgentRosterDTO & { isRetired?: boolean };

export type MeetingCallerSource = "acting_role" | "owner_ceo";

export type MeetingCallerRefusal =
  /** No owner-CEO operator is linked, and the acting view resolved no bot of its own. */
  | { reason: "operator_missing" }
  /** The acting view's bot is not on the roster. */
  | { reason: "no_acting_bot"; role: ActingRole }
  /** More than one live CTO: refuse rather than pick one (same discipline as `resolveActiveProjectCto`). */
  | { reason: "ambiguous_cto"; candidateIds: number[] }
  /** The resolved bot is retired. */
  | { reason: "retired_acting_bot"; candidateId: number }
  /** The resolved bot's rank is not one of `MEETING_CALLER_RANKS`. */
  | { reason: "rank_not_allowed"; candidateId: number; rank: Rank };

export type MeetingCallerResolution =
  | { ok: true; caller: MeetingCallerAgent; source: MeetingCallerSource }
  | { ok: false; refusal: MeetingCallerRefusal };

/** The serialisable view model the meeting surfaces render; safe to pass to client components. */
export interface MeetingCallerView {
  caller: AgentRosterDTO | null;
  source: MeetingCallerSource | null;
  /** Why the owner-CEO convenes instead of an acting-role bot; null when it is the acting bot. */
  note: string | null;
  /** Set when nobody may convene; the UI shows it in place of the composer. */
  error: string | null;
}

/** The authenticated operator is only usable if it still is the live owner-CEO. */
function usableOperator(operator: MeetingCallerAgent | null): MeetingCallerAgent | null {
  if (!operator) return null;
  if (operator.isRetired === true || operator.isOwner !== true || operator.rank !== "ceo") return null;
  return operator;
}

/** Rule (c): a resolved acting-role bot must be live, and its rank must be on the allowlist. */
function actingCaller(candidate: MeetingCallerAgent): MeetingCallerResolution {
  if (candidate.isRetired === true) {
    return { ok: false, refusal: { reason: "retired_acting_bot", candidateId: candidate.id } };
  }
  if (!isMeetingCallerRank(candidate.rank)) {
    return { ok: false, refusal: { reason: "rank_not_allowed", candidateId: candidate.id, rank: candidate.rank } };
  }
  return { ok: true, caller: candidate, source: "acting_role" };
}

/**
 * Resolves the convenor. The input carries no caller id by construction: only the acting role,
 * the fresh roster and the stored operator account.
 */
export function resolveMeetingCaller(input: {
  actingRole: ActingRole | null;
  agents: readonly MeetingCallerAgent[];
  operator: MeetingCallerAgent | null;
}): MeetingCallerResolution {
  const { actingRole, agents, operator } = input;
  const owner = usableOperator(operator);
  const ownerCeo = (): MeetingCallerResolution =>
    owner ? { ok: true, caller: owner, source: "owner_ceo" } : { ok: false, refusal: { reason: "operator_missing" } };

  if (actingRole === null) return ownerCeo();

  if (actingRole === "manager") {
    const manager = actingBotFor("manager", [...agents]);
    if (!manager) return { ok: false, refusal: { reason: "no_acting_bot", role: "manager" } };
    return actingCaller(manager);
  }

  // CTO view: exactly one live CTO, or the owner-CEO. `actingBotFor("cto", …)` is not used
  // here because its fallback would silently convene as a non-CTO level-2 bot — a guess.
  const ctos = agents.filter((agent) => agent.rank === "cto" && agent.isRetired !== true);
  if (ctos.length > 1) {
    return { ok: false, refusal: { reason: "ambiguous_cto", candidateIds: ctos.map((agent) => agent.id) } };
  }
  if (ctos.length === 1) return actingCaller(ctos[0]);
  return ownerCeo();
}

/** The composer's explicit label: whose rung the invitation rules are using. */
export function meetingCallerLabel(caller: { name: string; rank: Rank }): string {
  return `Speaking as ${caller.name}, ${rankLabel(caller.rank)}`;
}

/**
 * The note shown only when `source === "owner_ceo"`, so a human is told the acting view's bot
 * is not convening. `null` for an acting-role caller.
 */
export function meetingCallerNote(input: {
  source: MeetingCallerSource;
  actingRole: ActingRole | null;
  callerName: string;
}): string | null {
  if (input.source !== "owner_ceo") return null;
  if (input.actingRole === "cto") {
    return `No bot at CTO rank is on the roster, so the owner-CEO (${input.callerName}) convenes.`;
  }
  return `No acting view is active (demo mode), so the owner-CEO (${input.callerName}) convenes.`;
}
