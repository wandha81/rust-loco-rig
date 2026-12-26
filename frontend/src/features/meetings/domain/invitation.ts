import { isHigherManagement, rankLevel, type DiscussionKind, type HierarchyAgent } from "@/shared/rank";

/**
 * Meeting invitation policy: who may convene whom, where, and about what.
 * Extracted from `lib/hierarchy.ts` (WP6 slice 6i); the rank ladder itself
 * lives in `@/shared/rank`.
 */

export type HierarchyErrorCode =
  | "UNKNOWN_BOT"
  | "NOT_SENIOR"
  | "INVALID_PLACE"
  | "NOT_FOUND"
  | "SELF_INVITE"
  | "UPWARD_INVITE"
  | "SAME_LEVEL_INVITE"
  | "NOT_HIGHER_MANAGEMENT"
  | "NOT_YOUR_TEAM"
  | "NEEDS_GUEST"
  | "INVALID_AGENDA"
  | "INVALID_KIND";


export interface InviteCheck {
  ok: boolean;
  /** User-facing explanation, always safe to show. */
  error?: string;
  code?: HierarchyErrorCode;
}

const fail = (code: HierarchyErrorCode, error: string): InviteCheck => ({ ok: false, code, error });

/**
 * Who may be called into a meeting with whom.
 *
 * - `discussion` — a bot may invite someone below it, or someone on its own rung
 *   (CFO ⇄ CTO). Inviting upward is refused; same-rung is refused when sent as a
 *   summon, because a summon is an order.
 * - `summon` — only General Manager and above, and only bots that report into the
 *   caller's chain: its organisation, or the invitation team (`teamIds`).
 *   The invitee is the team member being pulled in, plus the rest of that team.
 * - `smallTalk` — a senior bot asks one or more junior bots to come to it for a
 *   short chat. Only strictly-downward invitations; peers cannot be called over.
 */
export function checkInvite(
  kind: DiscussionKind,
  caller: HierarchyAgent,
  invitee: HierarchyAgent,
  teamIds: number[] = [],
): InviteCheck {
  if (kind !== "discussion" && kind !== "summon" && kind !== "smallTalk") {
    return fail("INVALID_KIND", "Choose a small talk, a discussion or an urgent meeting.");
  }
  if (caller.id === invitee.id) return fail("SELF_INVITE", "A bot cannot convene a meeting with itself.");
  const mine = rankLevel(caller.rank);
  const theirs = rankLevel(invitee.rank);

  if (theirs < mine) {
    return fail("UPWARD_INVITE", `${invitee.name} is more senior than ${caller.name}. Lower levels cannot convene their seniors.`);
  }

  if (kind === "smallTalk") {
    if (theirs === mine) {
      return fail("SAME_LEVEL_INVITE", `A small talk is for a senior bot calling juniors over, so ${caller.name} cannot call a peer. Use a discussion instead.`);
    }
    return { ok: true };
  }

  // A discussion may go down the ladder or across it; the upward case is refused above.
  if (kind === "discussion") return { ok: true };

  // Urgent meetings (summon).
  if (theirs === mine) {
    return fail("SAME_LEVEL_INVITE", `Urgent meetings are for a manager's own team, so ${caller.name} cannot summon a peer. Use a discussion instead.`);
  }
  if (!isHigherManagement(caller.rank)) {
    return fail("NOT_HIGHER_MANAGEMENT", "Only General Manager and above can summon a team for an urgent meeting.");
  }
  const inTeam = invitee.department === caller.department || teamIds.includes(invitee.id);
  if (!inTeam) {
    return fail("NOT_YOUR_TEAM", `${invitee.name} is not in ${caller.name}'s team. Ask them for a discussion instead.`);
  }
  return { ok: true };
}

/** A short meeting topic derived from the agenda, for lists and headers. */
export function meetingTopic(agenda: string, max = 64): string {
  const flat = agenda.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > 24 ? cut.slice(0, space) : cut).trim()}…`;
}

export function validateAgenda(value: unknown): { agenda?: string; error?: string } {
  const agenda = typeof value === "string" ? value.replace(/\s+\n/g, "\n").trim() : "";
  if (agenda.length < 10) return { error: "Describe the agenda in at least 10 characters so the bots have something to discuss." };
  if (agenda.length > 600) return { error: "Keep the agenda under 600 characters." };
  return { agenda };
}

/** The bots a caller may convene a discussion with: everyone below, plus everyone on the same rung. */
export function discussionCandidates(caller: HierarchyAgent, agents: HierarchyAgent[]): HierarchyAgent[] {
  const level = rankLevel(caller.rank);
  return agents
    .filter((other) => other.id !== caller.id && rankLevel(other.rank) >= level)
    .sort((a, b) => rankLevel(a.rank) - rankLevel(b.rank) || a.name.localeCompare(b.name));
}

/** The bots a caller may summon: its own team, junior to it, when it is General Manager or above. */
export function summonCandidates(caller: HierarchyAgent, agents: HierarchyAgent[], teamIds: number[]): HierarchyAgent[] {
  if (!isHigherManagement(caller.rank)) return [];
  const level = rankLevel(caller.rank);
  return agents
    .filter(
      (other) =>
        other.id !== caller.id &&
        rankLevel(other.rank) > level &&
        (other.department === caller.department || teamIds.includes(other.id)),
    )
    .sort((a, b) => rankLevel(a.rank) - rankLevel(b.rank) || a.name.localeCompare(b.name));
}

/**
 * A meeting place: a room in the office plan. `caller` and `invitee` are shorthand for
 * "come to me" and "we go to them"; `room` names any room key, fixed or custom.
 */
export interface MeetingPlace {
  kind: "caller" | "invitee" | "room";
  room?: string;
}

export interface PlaceOption {
  kind: "caller" | "invitee" | "room";
  room: string;
  label: string;
}

/** Resolves the stored place into the room key the office should walk everyone to. */
export function resolvePlace(place: MeetingPlace, callerRoom: string, inviteeRoom: string): string {
  if (place.kind === "room" && place.room) return place.room;
  if (place.kind === "invitee") return inviteeRoom || callerRoom;
  return callerRoom;
}

/** "At Prime's office", for transcript headers and labels. */
export function placeLabel(roomName: string, place: MeetingPlace, callerName: string): string {
  if (place.kind === "caller") return `${callerName}'s ${roomName.toLowerCase()}`;
  if (place.kind === "invitee") return `the invitee's ${roomName.toLowerCase()}`;
  return `the ${roomName.toLowerCase()}`;
}

/** Bots that can be called over for a small talk: strictly junior to the caller. */
export function smallTalkCandidates(caller: HierarchyAgent, agents: HierarchyAgent[]): HierarchyAgent[] {
  return agents
    .filter((other) => other.id !== caller.id && rankLevel(other.rank) > rankLevel(caller.rank))
    .sort((a, b) => rankLevel(a.rank) - rankLevel(b.rank) || a.name.localeCompare(b.name));
}
