import "server-only";
import { desc, eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import type { ToolAuthorizationPrincipal } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { assertRimoraApiEnabled, requireRimoraActiveAgent as requireActiveAgent } from "@/features/tooling";
import type { MeetingConveneInput } from "../domain/rimora-meeting-types";
import type { DiscussionKind } from "@/shared/rank";
import { checkInvite, meetingTopic, resolvePlace, type MeetingPlace } from "../domain/invitation";
import { isHigherManagement, isRank, rankLevel, type HierarchyAgent } from "@/shared/rank";
import { localDiscussion } from "../domain/runtime";;
import { ROOMS, EDITABLE_ROOMS } from "@/features/workspace";

const KNOWN_ROOMS = new Set<string>([...EDITABLE_ROOMS, ...Object.keys(ROOMS)]);

export async function listRimoraMeetings(args: { limit: number; offset: number }) {
  assertRimoraApiEnabled();
  const rows = await db
    .select()
    .from(s.meetings)
    .orderBy(desc(s.meetings.createdAt), desc(s.meetings.id))
    .limit(args.limit)
    .offset(args.offset);
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    place: row.place,
    topic: row.topic,
    callerId: row.callerId,
    callerName: row.callerName,
    participantIds: row.participantIds,
    agenda: row.agenda,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function conveneRimoraMeeting(args: MeetingConveneInput, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  const activeAgents = await db.select().from(s.agents).where(eq(s.agents.isRetired, false));
  const toH = (a: { id: number; name: string; title: string; rank: string; department: string; isOwner: boolean }): HierarchyAgent => ({
    id: a.id,
    name: a.name,
    title: a.title,
    rank: isRank(a.rank) ? a.rank : "staff",
    department: a.department,
    isOwner: a.isOwner,
  });
  const callerH = toH(actor);
  const invitees = args.inviteeIds.map((id) => activeAgents.find((a) => a.id === id));
  if (invitees.some((a) => !a)) throw new ToolExecutionError("not_found", "One or more invited bots are no longer active.");
  const teamIds = args.kind === "summon"
    ? activeAgents
        .filter((a) => a.id !== actor.id && a.department === actor.department && a.tier !== "concierge" && a.tier !== "security"
          && isRank(a.rank) && rankLevel(a.rank) > rankLevel(actor.rank))
        .map((a) => a.id)
    : [];
  if (args.kind === "summon" && !isHigherManagement(actor.rank)) {
    throw new ToolExecutionError("denied", "Only General Manager and above can summon a team.");
  }
  for (const invitee of invitees) {
    const check = checkInvite(args.kind, callerH, toH(invitee!), teamIds);
    if (!check.ok) throw new ToolExecutionError("denied", check.error ?? "That invitation is not allowed.");
  }
  const participantIds = [...new Set([actor.id, ...args.inviteeIds, ...(args.kind === "summon" ? teamIds : [])])].slice(0, 9);
  const place: MeetingPlace = args.room && KNOWN_ROOMS.has(args.room)
    ? { kind: "room", room: args.room }
    : args.kind === "smallTalk"
      ? { kind: "caller" }
      : { kind: "room", room: "scrum" };
  const safeRoom = resolvePlace(place, actor.room, invitees[0]?.room ?? actor.room);
  const guests = participantIds
    .filter((id) => id !== actor.id)
    .map((id) => activeAgents.find((a) => a.id === id))
    .filter((a): a is NonNullable<typeof a> => Boolean(a))
    .map(toH);
  const transcript = localDiscussion({
    kind: args.kind,
    agenda: args.agenda,
    place: ROOMS[safeRoom]?.name ?? safeRoom,
    caller: callerH,
    participants: guests,
    facts: new Map(),
  });
  const topic = meetingTopic(args.agenda);
  const [row] = await db.insert(s.meetings).values({
    kind: args.kind,
    place: safeRoom,
    topic,
    callerId: actor.id,
    callerName: actor.name,
    participantIds,
    agenda: args.agenda,
    transcript,
    source: "local",
    sourceLabel: "RIMORA MCP",
  }).returning();
  return { id: row.id, kind: args.kind, topic, place: safeRoom, participantIds };
}
