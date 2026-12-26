/**
 * Office micro-simulation (extracted from `scene.ts`): peer visits, shared
 * spots, and huddle state machines ticking on sim minutes.
 */
import { MICRO_SHARED_SPOTS, facingYaw, initialMicroDelay, isMacroWork, isMicroParticipant, peerApproachCandidates, pickPeerConsultLabel } from "@/features/workspace/ui/office/micro-sim";
import { type Pt } from "@/features/workspace";
import { activityAt, type SimContext } from "@/features/workspace";
import { buildOfficeRouter } from "@/features/workspace/ui/office/routing";
import { createOfficeBots } from "./scene-bots";
import { type Bot } from "./scene-bot-types";
import { createCameraRig } from "./scene-camera";
import { createPresence } from "./scene-presence";
import { createWorkstation } from "./scene-workstation";
import type { OfficeOptions } from "./scene-types";

interface MicroSimDeps {
  botSys: ReturnType<typeof createOfficeBots>;
  camRig: ReturnType<typeof createCameraRig>;
  routeOffice: ReturnType<typeof buildOfficeRouter>;
  transformPoint: (roomKey: string, x: number, z: number) => Pt;
  presenceBotTargets: ReturnType<typeof createPresence>["presenceBotTargets"];
  workstation: ReturnType<typeof createWorkstation>["workstation"];
  walker: ReturnType<typeof createWorkstation>["walker"];
  opts: OfficeOptions;
}

export function createMicroSim(deps: MicroSimDeps) {
  const { botSys, camRig, routeOffice, transformPoint, presenceBotTargets, workstation, walker, opts } = deps;
  const { bots, botById, movement, alwaysOn, enableMicroSim, tourGuest } = botSys;

  let microClock = 0;
  let microSeed = 1337;
  let microSlotCounter = 0;
  const nextRand = () => {
    microSeed = (microSeed * 1664525 + 1013904223) >>> 0;
    return microSeed / 0x100000000;
  };

  function releaseMicroPartner(caller: Bot) {
    if (caller.micro?.kind !== "visit_peer") return;
    const partner = botById.get(caller.micro.partnerId);
    if (
      partner?.micro?.kind === "locked" &&
      partner.micro.partnerId === caller.agent.id
    ) {
      partner.micro = { kind: "desk", until: microClock + 6 + nextRand() * 6 };
    }
  }

  function clearMicroAll() {
    microSlotCounter = 0;
    for (const b of bots) b.micro = null;
  }

  function stepMicroSim(minute: number, ctx: SimContext, microDt: number) {
    microClock += microDt;

    for (const b of bots) {
      const act = activityAt(b.agent, minute, ctx, { movement, alwaysOn });
      const tourGuide =
        Boolean(presenceBotTargets.get(b.agent.id)) ||
        (opts.tour?.guideId === b.agent.id && tourGuest !== null) ||
        (walker !== null && b.agent.id === workstation?.agentId);
      const pauseMicro = b.agent.id === botSys.chattingAgentId || b.agent.id === camRig.selectedId;
      const eligible =
        enableMicroSim &&
        !tourGuide &&
        !pauseMicro &&
        isMicroParticipant(b.agent) &&
        isMacroWork(act.kind);

      if (!eligible) {
        releaseMicroPartner(b);
        b.micro = null;
        if (b.agent.id === botSys.chattingAgentId && isMacroWork(act.kind)) {
          b.path = [];
        }
        continue;
      }

      if (b.micro === null) {
        b.micro = {
          kind: "desk",
          until: microClock + initialMicroDelay(microSlotCounter++),
        };
      }
    }

    const activeAwayCount = () =>
      bots.filter(
        (b) =>
          b.micro?.kind === "visit_peer" || b.micro?.kind === "visit_spot",
      ).length;
    const maxAway = Math.max(4, Math.floor(bots.length * 0.34));

    const targetedPartnerIds = new Set<number>();
    // One visitor per destination: two bots must never stand on the same spot.
    const reservedMicroSpots = new Set<string>();
    const microSpotKey = (p: readonly [number, number]) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
    for (const b of bots) {
      if (b.micro?.kind === "visit_peer") {
        targetedPartnerIds.add(b.micro.partnerId);
        reservedMicroSpots.add(microSpotKey(b.micro.target));
      } else if (b.micro?.kind === "visit_spot") {
        reservedMicroSpots.add(microSpotKey(b.micro.target));
      }
    }

    for (const b of bots) {
      const m = b.micro;
      if (!m) continue;

      if (m.kind === "locked") {
        const caller = botById.get(m.partnerId);
        if (
          !caller ||
          caller.micro?.kind !== "visit_peer" ||
          caller.micro.partnerId !== b.agent.id ||
          microClock >= m.until
        ) {
          b.micro = { kind: "desk", until: microClock + 6 + nextRand() * 6 };
        }
        continue;
      }

      if (m.kind === "visit_peer") {
        const partner = botById.get(m.partnerId);
        if (
          !partner ||
          !partner.micro ||
          partner.agent.id === botSys.chattingAgentId ||
          !isMacroWork(activityAt(partner.agent, minute, ctx, { movement, alwaysOn }).kind)
        ) {
          b.micro = { kind: "desk", until: microClock + 4 + nextRand() * 4 };
          continue;
        }

        if (m.stage === "walk") {
          if (partner.micro.kind !== "desk" || microClock >= m.until) {
            b.micro = { kind: "desk", until: microClock + 4 + nextRand() * 4 };
            continue;
          }
          const distToTarget = Math.hypot(
            b.pos[0] - m.target[0],
            b.pos[1] - m.target[1],
          );
          if (distToTarget < 0.35 && b.path.length === 0) {
            const partnerDist = Math.hypot(
              partner.pos[0] - b.pos[0],
              partner.pos[1] - b.pos[1],
            );
            if (partnerDist < 2.4) {
              const talkUntil = microClock + 4.8 + nextRand() * 2.4;
              b.micro = {
                ...m,
                stage: "talk",
                face: facingYaw(b.pos, partner.pos),
                until: talkUntil,
              };
              partner.micro = {
                kind: "locked",
                partnerId: b.agent.id,
                face: facingYaw(partner.pos, b.pos),
                until: talkUntil,
                label: `Chatting with ${b.agent.name}`,
              };
            } else {
              b.micro = { kind: "desk", until: microClock + 4 + nextRand() * 4 };
            }
          }
        } else if (microClock >= m.until) {
          releaseMicroPartner(b);
          b.micro = { kind: "desk", until: microClock + 7 + nextRand() * 7 };
        }
        continue;
      }

      if (m.kind === "visit_spot") {
        if (m.stage === "walk") {
          const distToSpot = Math.hypot(
            b.pos[0] - m.target[0],
            b.pos[1] - m.target[1],
          );
          if (distToSpot < 0.35 && b.path.length === 0) {
            b.micro = {
              ...m,
              stage: "idle",
              until: microClock + 3.8 + nextRand() * 2.2,
            };
          } else if (microClock >= m.until) {
            b.micro = { kind: "desk", until: microClock + 6 + nextRand() * 5 };
          }
        } else if (microClock >= m.until) {
          b.micro = { kind: "desk", until: microClock + 7 + nextRand() * 7 };
        }
        continue;
      }

      // m.kind === "desk"
      if (microClock < m.until) continue;
      if (b.path.length > 0 || activeAwayCount() >= maxAway) {
        m.until = microClock + 1.5 + nextRand() * 2;
        continue;
      }

      let dispatched = false;
      const preferPeer = nextRand() < 0.6;
      if (preferPeer) {
        const candidates = bots.filter(
          (p) =>
            p !== b &&
            p.micro?.kind === "desk" &&
            p.path.length === 0 &&
            !targetedPartnerIds.has(p.agent.id),
        );
        if (candidates.length > 0) {
          const startIdx = Math.floor(nextRand() * candidates.length);
          for (let offset = 0; offset < candidates.length; offset++) {
            const partner = candidates[(startIdx + offset) % candidates.length];
            const spots = peerApproachCandidates(partner.pos, partner.face);
            const reachable = spots.find(
              (pt) => routeOffice(b.pos, pt).length > 0 && !reservedMicroSpots.has(microSpotKey(pt)),
            );
            if (reachable) {
              targetedPartnerIds.add(partner.agent.id);
              reservedMicroSpots.add(microSpotKey(reachable));
              b.micro = {
                kind: "visit_peer",
                partnerId: partner.agent.id,
                stage: "walk",
                target: reachable,
                face: facingYaw(reachable, partner.pos),
                until: microClock + 25,
                label: pickPeerConsultLabel(b.agent, partner.agent),
              };
              dispatched = true;
              break;
            }
          }
        }
      }

      if (!dispatched) {
        const spotStart = Math.floor(nextRand() * MICRO_SHARED_SPOTS.length);
        for (let offset = 0; offset < MICRO_SHARED_SPOTS.length; offset++) {
          const spot =
            MICRO_SHARED_SPOTS[(spotStart + offset) % MICRO_SHARED_SPOTS.length];
          const target = transformPoint(spot.room, spot.x, spot.z);
          if (Math.hypot(b.pos[0] - target[0], b.pos[1] - target[1]) < 1.5) {
            continue;
          }
          if (reservedMicroSpots.has(microSpotKey(target))) {
            continue;
          }
          if (routeOffice(b.pos, target).length > 0) {
            reservedMicroSpots.add(microSpotKey(target));
            const lookAt = transformPoint(spot.room, spot.lookX, spot.lookZ);
            b.micro = {
              kind: "visit_spot",
              room: spot.room,
              label: spot.label,
              stage: "walk",
              target,
              face: facingYaw(target, lookAt),
              until: microClock + 25,
            };
            dispatched = true;
            break;
          }
        }
      }

      if (!dispatched) {
        m.until = microClock + 5 + nextRand() * 5;
      }
    }
  }
  return { stepMicroSim, clearMicroAll };
}
