/** Per-bot frame update (extracted from `scene.ts`). */
import { computeAnimTimeScale, resolveActivityAnim } from "./bot-glb";
import { isMacroWork } from "@/features/workspace/ui/office/micro-sim";
import { destinationFor, roomName } from "@/features/workspace/ui/office/walk-graph";
import { slotSeat, type Pt, type Spot, type OfficeLayoutConfig } from "@/features/workspace";
import { activityAt, HUDDLE_MINUTES, type SimContext } from "@/features/workspace";
import type { TourAgentDTO } from "@/features/agents";
import { BOT_RADIUS, gatherSpots, safeCompanionTarget, type RoomBounds, type YieldPeer } from "@/features/workspace";
import { buildOfficeRouter, officeObstacleWorld } from "@/features/workspace/ui/office/routing";
import { advanceOfficeBot } from "@/features/workspace/ui/office/bot-motion";
import { RING } from "./scene-palette";
import { createLabelPlacer } from "./scene-labels";
import { createOfficeBots } from "./scene-bots";
import { BOT_WALL_CLEARANCE, REROUTE_THROTTLE_SECONDS, lerpAngle, type Bot } from "./scene-bot-types";
import { createCameraRig } from "./scene-camera";
import { createPresence } from "./scene-presence";
import { createEmployeeWalk } from "./scene-walk";
import { createWorkstation } from "./scene-workstation";
import type { OfficeOptions, OfficeWorkstationOptions } from "./scene-types";

interface BotUpdaterDeps {
  layout: OfficeLayoutConfig;
  routeOffice: ReturnType<typeof buildOfficeRouter>;
  obstacles: ReturnType<typeof officeObstacleWorld>;
  wrapSeat: (agent: TourAgentDTO) => Spot | null;
  roomBoundsFor: (key: string) => RoomBounds | null;
  transformPoint: (roomKey: string, x: number, z: number) => Pt;
  botSys: ReturnType<typeof createOfficeBots>;
  camRig: ReturnType<typeof createCameraRig>;
  firstNameOf: (full: string) => string;
  place: ReturnType<typeof createLabelPlacer>["place"];
  hide: ReturnType<typeof createLabelPlacer>["hide"];
  presenceBotTargets: ReturnType<typeof createPresence>["presenceBotTargets"];
  liveWalkTarget: ReturnType<typeof createEmployeeWalk>["liveWalkTarget"];
  workstation: ReturnType<typeof createWorkstation>["workstation"];
  walker: ReturnType<typeof createWorkstation>["walker"];
  walkCfg: NonNullable<OfficeWorkstationOptions["walk"]> | null;
  reduced: boolean;
  opts: OfficeOptions;
  frameState: { compactMode: boolean };
}

export function createBotUpdater(deps: BotUpdaterDeps) {
  const { layout, routeOffice, obstacles, wrapSeat, roomBoundsFor, transformPoint, botSys, camRig, firstNameOf, place, hide, presenceBotTargets, liveWalkTarget, workstation, walker, walkCfg, reduced, opts, frameState } = deps;
  const { bots, ranks, movement, movementPreset, alwaysOn, tourGuest, tourPosition } = botSys;

  function updateBot(
    b: Bot,
    minute: number,
    ctx: SimContext,
    initialLoad: boolean,
    timeJumped: boolean,
    walk: number,
    simSpeed: number,
    dt: number,
    t: number,
  ) {
    const act = activityAt(b.agent, minute, ctx, { movement, alwaysOn });
    const wasVisible = b.group.visible;
    const presenceBot = presenceBotTargets.get(b.agent.id) ?? null;
    const tourGuide = !presenceBot && opts.tour?.guideId === b.agent.id && tourGuest !== null;
    const walkGuide = !presenceBot && !tourGuide && walker !== null && b.agent.id === workstation?.agentId;
    const companionActive = Boolean(presenceBot || tourGuide || walkGuide);
    const followLeader: Pt | null = presenceBot ? null : walkGuide ? walker!.pos : tourGuide ? tourPosition : null;
    const preservingWalkMovement = Boolean(
      ctx.liveWalk?.participantIds.includes(b.agent.id) &&
      (ctx.liveWalk.returning || act.kind === "walk"),
    );
    const walkingToLiveMeeting = Boolean(
      movementPreset.scheduleMovement &&
      ctx.liveMeeting &&
      minute >= ctx.liveMeeting.until - HUDDLE_MINUTES &&
      minute < ctx.liveMeeting.until &&
      ctx.liveMeeting.participantIds.includes(b.agent.id),
    );
    const working = act.kind === "work" || act.kind === "overtime" || act.kind === "return";
    // A bot works at its own saved workstation; the built-in seat list is only the fallback.
    const seatSpot: Spot | null = working ? (slotSeat(layout, b.agent.room, b.agent.deskIndex) ?? wrapSeat(b.agent)) : null;
    const activeWalk = act.kind === "walk" && ctx.liveWalk?.participantIds.includes(b.agent.id) ? ctx.liveWalk : null;
    const journey = activeWalk?.waypoints ?? (act.kind === "wander" ? act.journey : undefined);
    const journeyId = activeWalk ? `walk-${activeWalk.id}` : journey ? act.journeyId ?? null : null;
    if (journeyId !== b.journeyId) {
      b.journeyId = journeyId;
      b.journeyIndex = 0;
      b.blockedDestKey = null;
    }
    if (journey && !activeWalk && b.journeyIndex < journey.length - 1) {
      const current = journey[b.journeyIndex];
      if (current && Math.hypot(b.pos[0] - current[0], b.pos[1] - current[1]) < 0.35) b.journeyIndex++;
    }
    const routeIndex = activeWalk ? botSys.liveWalkIndex : b.journeyIndex;
    const guideTarget: Pt | null = presenceBot
      ? [presenceBot.x, presenceBot.z]
      : walkGuide
        ? (() => {
            const input = walkCfg!.inputRef.current;
            const ahead = input.view === "first" ? 1.8 : -1.6;
            return [
              Math.round((walker!.pos[0] + Math.sin(walker!.yaw) * ahead) * 2) / 2,
              Math.round((walker!.pos[1] + Math.cos(walker!.yaw) * ahead) * 2) / 2,
            ];
          })()
        : tourGuide
          ? (() => {
              const ahead = opts.tour!.inputRef.current.view === "first" ? 1.8 : -1.6;
              return [
                Math.round((tourPosition[0] + Math.sin(botSys.tourYaw) * ahead) * 2) / 2,
                Math.round((tourPosition[1] + Math.cos(botSys.tourYaw) * ahead) * 2) / 2,
              ];
            })()
          : null;
    const routeTarget = guideTarget ? safeCompanionTarget(guideTarget, b.pos, followLeader ?? [presenceBot!.x, presenceBot!.z], routeOffice, obstacles.structural, BOT_RADIUS) : journey?.[Math.min(routeIndex, journey.length - 1)];
    const rawSpot: Spot = routeTarget
      ? {
          x: routeTarget[0],
          z: routeTarget[1],
          face: presenceBot
            ? presenceBot.yaw
            : companionActive && followLeader
              ? (() => {
                  const dx = followLeader[0] - routeTarget[0];
                  const dz = followLeader[1] - routeTarget[1];
                  const fallback = walkGuide ? walker!.yaw : botSys.tourYaw;
                  return Math.hypot(dx, dz) > 0.05 ? Math.atan2(dx, dz) : fallback;
                })()
              : 0,
        }
      : seatSpot ?? destinationFor(b.agent, act, ranks, ctx);
    const roomKey = act.kind === "work" || act.kind === "overtime" || act.kind === "return" ? b.agent.room
      : act.kind === "scrum" ? "scrum"
        : act.kind === "huddle" || act.kind === "chat" || act.kind === "summon" ? act.room
        : act.kind === "meeting" ? "ceo"
          : act.kind === "walkabout" ? "employees"
            : act.kind === "breakfast" ? "cafeteria"
              : act.kind === "lunch" ? act.room
                : act.kind === "dinner" ? "restaurant"
                  : act.kind === "smoke" ? "smoking"
                    : act.kind === "post" ? (b.agent.tier === "security" ? "gate" : "lobby") : "outside";
    const deskOverride = (act.kind === "work" || act.kind === "overtime" || act.kind === "return" || act.kind === "post") ? layout.desks[String(b.agent.id)] : undefined;
    // Meetings gather inside the booked room's live floorplan rectangle. There is no
    // hardcoded seat/stand table here: moving or resizing the room moves the group with it.
    let customSpot: { x: number; z: number; face: number } | null = null;
    if (act.kind === "huddle" || act.kind === "chat" || act.kind === "summon") {
      const bounds = roomBoundsFor(roomKey);
      if (bounds) {
        const attendees = act.participantIds ?? [];
        const i = Math.max(0, attendees.indexOf(b.agent.id));
        const spots = gatherSpots(bounds, Math.max(1, attendees.length));
        const [x, z] = spots[i] ?? [bounds.x, bounds.z];
        customSpot = { x, z, face: Math.atan2(bounds.x - x, bounds.z - z) };
      }
    }
    const [baseX, baseZ] = routeTarget ? activeWalk ? liveWalkTarget(activeWalk, b.agent.id, routeIndex) : routeTarget
      : customSpot ? [customSpot.x, customSpot.z]
      : deskOverride ? [deskOverride.x, deskOverride.z]
        : seatSpot ? [seatSpot.x, seatSpot.z] : transformPoint(roomKey, rawSpot.x, rawSpot.z);
    const baseFace = customSpot ? customSpot.face : deskOverride ? (deskOverride.rotation * Math.PI) / 180 : rawSpot.face;
    const micro = !routeTarget && isMacroWork(act.kind) ? b.micro : null;
    const [x, z] =
      micro?.kind === "visit_peer" || micro?.kind === "visit_spot"
        ? micro.target
        : [baseX, baseZ];
    const spotFace =
      micro?.kind === "visit_peer" || micro?.kind === "visit_spot" || micro?.kind === "locked"
        ? micro.face
        : baseFace;
    const spot: Spot = { ...rawSpot, x, z, face: spotFace };
    const key = `${spot.x},${spot.z},${spot.face}`;
    const dest: Pt = [spot.x, spot.z];

    const shouldTeleport = initialLoad || (timeJumped && (!wasVisible || act.kind === "off"));
    if (shouldTeleport && !walkingToLiveMeeting && !preservingWalkMovement) {
      b.pos = [spot.x, spot.z];
      b.node = dest;
      b.path = [];
      b.face = spot.face;
    } else if (key !== b.destKey) {
      b.path = routeOffice(b.pos, dest);
      b.blockedDestKey = b.path.length === 0 && Math.hypot(b.pos[0] - dest[0], b.pos[1] - dest[1]) >= 0.3 ? key : null;
    }
    b.destKey = key;
    b.restFace = spot.face;

    const yieldPeers: YieldPeer[] = bots.filter((other) => other !== b && other.group.visible).map((other) => ({
      id: other.agent.id, x: other.pos[0], z: other.pos[1],
      nextX: other.path.length ? other.path[0][0] : null, nextZ: other.path.length ? other.path[0][1] : null,
    }));
    advanceOfficeBot({ state: b, id: b.agent.id, peers: yieldPeers, distance: walk * dt, now: t,
      destination: dest, destinationKey: key, structural: obstacles.structural, route: routeOffice,
      wallClearance: BOT_WALL_CLEARANCE, rerouteThrottle: REROUTE_THROTTLE_SECONDS });
    const moving = b.path.length > 0;
    // A bot anchored at its own desk is never displaced by crowding; everyone else yields.
    b.movable = moving || !(act.kind === "work" || act.kind === "overtime" || act.kind === "return" || act.kind === "post");
    const want = moving ? b.heading : b.restFace;
    b.face = reduced ? want : lerpAngle(b.face, want, 1 - Math.exp(-dt * 10));

    const hidden = act.kind === "off" && !moving && !companionActive;
    b.group.visible = !hidden;
    b.group.position.set(b.pos[0], 0, b.pos[1]);
    b.group.rotation.y = b.face;

    const selected = b.agent.id === camRig.selectedId;
    const isChatting = b.agent.id === botSys.chattingAgentId;
    const isTourSpeaking = tourGuide && botSys.tourRoom !== null;
    const workFirstName = walkGuide && workstation ? firstNameOf(workstation.employee.name) : "";
    const microAnim =
      micro?.kind === "visit_peer" && micro.stage === "talk"
        ? "Talk"
        : micro?.kind === "locked"
          ? "Talk"
          : micro?.kind === "visit_spot" && micro.stage === "idle"
            ? "Idle"
            : null;
    const resolvedAnim = resolveActivityAnim({
      activityKind: act.kind,
      moving,
      isChatting,
      isTourSpeaking,
      isSelected: selected,
      microAnim,
    });
    if (b.glbInstance) {
      b.inner.position.y = 0;
      b.inner.rotation.z = 0;
      if (!hidden) {
        const timeScale = computeAnimTimeScale({
          anim: resolvedAnim,
          simSpeed,
          walkSpeed: walk,
          isChatting,
          isTourSpeaking,
          isSelected: selected,
          reducedMotion: false,
        });
        b.glbInstance.update(resolvedAnim, dt, timeScale, reduced);
      }
    } else if (!reduced) {
      if (moving && walk > 0) {
        b.inner.position.y = Math.abs(Math.sin(t * 9 + b.phase)) * 0.07;
        b.inner.rotation.z = Math.sin(t * 9 + b.phase) * 0.05;
      } else {
        b.inner.position.y = 0.012 + Math.sin(t * 2 + b.phase) * 0.012;
        b.inner.rotation.z = 0;
      }
    }

    const isMicroAway =
      micro?.kind === "visit_peer" ||
      micro?.kind === "visit_spot" ||
      micro?.kind === "locked";
    b.ringMat.color.setHex(
      moving || isMicroAway ? RING.walk : RING[act.kind],
    );
    b.ringMat.opacity = moving ? 0.55 : 0.95;
    b.ring.scale.setScalar(selected ? 1.5 + (reduced ? 0 : Math.sin(t * 4) * 0.08) : 1);

    if (b.screen) {
      const on =
        !moving &&
        (act.kind === "work" || act.kind === "overtime") &&
        (!micro || micro.kind === "desk");
      b.screen.emissiveIntensity += ((on ? 1 : 0.04) - b.screen.emissiveIntensity) * Math.min(1, dt * 6);
    }

    if (!hidden && (b.cta || selected || b.agent.id === camRig.hoverId)) {
      if (!b.cta) {
        const microLabel =
          micro?.kind === "visit_peer"
            ? micro.label
            : micro?.kind === "locked"
              ? micro.label
              : micro?.kind === "visit_spot"
                ? micro.label
                : null;
        const text = presenceBot
          ? moving ? `Walking with ${presenceBot.label}` : `With ${presenceBot.label}`
          : walkGuide
            ? moving ? `Walking with ${workFirstName}` : `With ${workFirstName}`
            : tourGuide
              ? moving ? "Accompanying the tour" : isTourSpeaking ? "Presenting this room" : "Tour guide"
              : microLabel
                ? microLabel
                : moving ? (act.kind === "off" ? "Heading home" : `Walking to ${roomName(act.room).toLowerCase()}`) : act.label;
        if (text !== b.statusText) {
          b.statusText = text;
          b.statusEl.textContent = text;
        }
      }
      const below = b.cta && frameState.compactMode;
      const seated = resolvedAnim === "Typing";
      const tagY = below ? 0 : (b.agent.isOwner ? 2.05 : 1.9) - (seated ? 0.22 : 0);
      place(b.tag, b.pos[0], tagY, b.pos[1], below ? "below" : "above");
    } else {
      hide(b.tag);
    }
  }
  return { updateBot };
}
