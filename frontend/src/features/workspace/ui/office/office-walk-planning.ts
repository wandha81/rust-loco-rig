import { roomDoorOutside, type OfficeLayoutConfig } from "@/features/workspace";
import { OFFICE_WALK_POINTS, activityAt, planShift, type LiveWalk, type SimContext } from "@/features/workspace";
import { discussionCandidates } from "@/features/meetings";
import { toHierarchyAgent } from "@/shared/rank";;
import { officeBotAlwaysOn } from "@/features/workspace/domain/office-hours";
import { officeBotMovement, officeBotMovementPreset, type OfficeBotMovement } from "@/features/workspace";
import type { AgentRosterDTO } from "@/features/agents";
import { STAFF_TIERS } from "./office-view-shared";

/**
 * Pure walk planning for the live office: ambient bot movement settings,
 * user/autonomous walk construction, and the replay clock constants.
 * Extracted from OfficeView.tsx (slice 4ab).
 */
export const SPEEDS = [
  { v: 1, label: "1×" },
  { v: 60, label: "60×" },
  { v: 600, label: "600×" },
];
export const JUMPS = [
  { m: 7 * 60 + 45, label: "Breakfast" },
  { m: 9 * 60 + 32, label: "Stand-up" },
  { m: 11 * 60 + 3, label: "Exec sync" },
  { m: 12 * 60 + 40, label: "Lunch" },
  { m: 15 * 60 + 3, label: "Floor walk" },
  { m: 18 * 60 + 50, label: "Overtime dinner" },
];
/**
 * Ambient movement comes from a public build-time variable so the scene can read it without a
 * server prop. `next build` inlines the value, so a container needs a rebuild to pick up a change.
 */
export const BOT_MOVEMENT = officeBotMovement(process.env.NEXT_PUBLIC_OFFICE_BOT_MOVEMENT);
export const BOT_MOVEMENT_PRESET = officeBotMovementPreset(BOT_MOVEMENT);
/** Bots may work around the clock. Default off, so the shift behavior stays the default. */
export const BOT_ALWAYS_ON = officeBotAlwaysOn(process.env.NEXT_PUBLIC_OFFICE_BOT_ALWAYS_ON);
const WALK_DURATION_MINUTES = 12;
const AUTONOMOUS_WALK_LIMITS = {
  maxWalksPerWorkday: 2,
  maxInvitees: 2,
  attemptDelayMinutes: 60,
  attemptSpreadMinutes: 10,
  attemptSlots: 6,
} as const;

export const nowMinute = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
};

export function makeWalk(
  caller: AgentRosterDTO,
  inviteeIds: number[],
  startedAt: number,
  source: LiveWalk["source"],
  layout: OfficeLayoutConfig,
): LiveWalk | null {
  const entrance = roomDoorOutside(layout, caller.room);
  if (!entrance) return null;
  const nearest = OFFICE_WALK_POINTS.reduce((best, point, index) => {
    const distance = Math.hypot(point[0] - entrance.point[0], point[1] - entrance.point[1]);
    return distance < best.distance ? { index, distance } : best;
  }, { index: 0, distance: Infinity }).index;
  const direction = nearest < OFFICE_WALK_POINTS.length / 2 ? 1 : -1;
  const tour = Array.from({ length: OFFICE_WALK_POINTS.length }, (_, step) =>
    OFFICE_WALK_POINTS[(nearest + step * direction + OFFICE_WALK_POINTS.length * 2) % OFFICE_WALK_POINTS.length],
  );
  return {
    id: source === "user" ? Date.now() : 1_000_000 + Math.round(startedAt) * 1000 + caller.id,
    callerId: caller.id,
    participantIds: [caller.id, ...inviteeIds],
    source,
    startedAt,
    until: startedAt + WALK_DURATION_MINUTES,
    waypoints: [entrance.point, ...tour],
    gatherAxis: entrance.gatherAxis,
    label: `${caller.name} is taking an office walk with ${inviteeIds.length} ${inviteeIds.length === 1 ? "colleague" : "colleagues"}`,
  };
}

export function planAutonomousWalks(
  staff: AgentRosterDTO[],
  agents: AgentRosterDTO[],
  ctx: SimContext,
  layout: OfficeLayoutConfig,
  movement: OfficeBotMovement,
  alwaysOn: boolean,
): LiveWalk[] {
  if (!officeBotMovementPreset(movement).scheduleMovement) return [];
  const byId = new Map(agents.map((agent) => [agent.id, agent]));
  const hierarchyAgents = agents.map(toHierarchyAgent);
  const available = (agent: AgentRosterDTO, minute: number) =>
    ["work", "overtime", "wander"].includes(activityAt(agent, minute, ctx, { movement, alwaysOn }).kind);
  const attempts = staff
    .map((agent) => ({
      agent,
      minute: planShift(agent).start + AUTONOMOUS_WALK_LIMITS.attemptDelayMinutes +
        (agent.id % AUTONOMOUS_WALK_LIMITS.attemptSlots) * AUTONOMOUS_WALK_LIMITS.attemptSpreadMinutes,
    }))
    .sort((a, b) => a.minute - b.minute || a.agent.id - b.agent.id);
  const walks: LiveWalk[] = [];

  for (const { agent, minute } of attempts) {
    if (walks.length >= AUTONOMOUS_WALK_LIMITS.maxWalksPerWorkday || !available(agent, minute)) continue;
    if (walks.some((walk) => walk.until > minute)) continue;
    const candidates = discussionCandidates(toHierarchyAgent(agent), hierarchyAgents)
      .map((candidate) => byId.get(candidate.id))
      .filter((candidate): candidate is AgentRosterDTO => Boolean(
        candidate &&
        STAFF_TIERS.includes(candidate.tier) &&
        available(candidate, minute),
      ));
    if (!candidates.length) continue;
    const offset = agent.id % candidates.length;
    const invitees = [...candidates.slice(offset), ...candidates.slice(0, offset)]
      .slice(0, AUTONOMOUS_WALK_LIMITS.maxInvitees);
    const walk = makeWalk(agent, invitees.map((invitee) => invitee.id), minute, "autonomous", layout);
    if (walk) walks.push(walk);
  }
  return walks;
}
