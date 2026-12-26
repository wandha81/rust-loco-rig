/**
 * Office frame loop (extracted from `scene.ts`): per-frame sim stepping,
 * tour/walk/presence updates, marker/screen-hint placement, and rendering.
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { slotSeat, type Spot, type OfficeLayoutConfig } from "@/features/workspace";
import type { TourAgentDTO } from "@/features/agents";
import { BOT_MIN_DISTANCE, separateBodies } from "@/features/workspace";
import { officeObstacleWorld } from "@/features/workspace/ui/office/routing";
import { clampOfficeBotBodies } from "@/features/workspace/ui/office/bot-motion";
import { buildOfficeLabels, createLabelPlacer } from "./scene-labels";
import { buildPersistedFurniture } from "./scene-persisted";
import { createOfficeBots } from "./scene-bots";
import { BOT_WALL_CLEARANCE, type Bot } from "./scene-bot-types";
import { createCameraRig } from "./scene-camera";
import { createPresence } from "./scene-presence";
import { createEmployeeWalk } from "./scene-walk";
import { createWorkstation } from "./scene-workstation";
import type { OfficeOptions, OfficeWorkstationOptions } from "./scene-types";

import { createMicroSim } from "./scene-micro-sim";
import { createBotUpdater } from "./scene-bot-update";

interface FrameDeps {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  layout: OfficeLayoutConfig;
  obstacles: ReturnType<typeof officeObstacleWorld>;
  wrapSeat: (agent: TourAgentDTO) => Spot | null;
  dashboardBars: ReturnType<typeof buildPersistedFurniture>["dashboardBars"];
  labels: ReturnType<typeof buildOfficeLabels>["labels"];
  screenHint: ReturnType<typeof buildOfficeLabels>["screenHint"];
  markers: ReturnType<typeof buildOfficeLabels>["markers"];
  areaMarkers: ReturnType<typeof buildOfficeLabels>["areaMarkers"];
  botSys: ReturnType<typeof createOfficeBots>;
  workstation: ReturnType<typeof createWorkstation>["workstation"];
  walker: ReturnType<typeof createWorkstation>["walker"];
  camRig: ReturnType<typeof createCameraRig>;
  place: ReturnType<typeof createLabelPlacer>["place"];
  hide: ReturnType<typeof createLabelPlacer>["hide"];
  updateRemotePresences: ReturnType<typeof createPresence>["updateRemotePresences"];
  updateTour: ReturnType<typeof createPresence>["updateTour"];
  updateWalker: ReturnType<typeof createEmployeeWalk>["updateWalker"];
  liveWalkTarget: ReturnType<typeof createEmployeeWalk>["liveWalkTarget"];
  walkCfg: NonNullable<OfficeWorkstationOptions["walk"]> | null;
  opts: OfficeOptions;
  stepMicroSim: ReturnType<typeof createMicroSim>["stepMicroSim"];
  updateBot: ReturnType<typeof createBotUpdater>["updateBot"];
  clearMicroAll: ReturnType<typeof createMicroSim>["clearMicroAll"];
  frameState: { compactMode: boolean };
}

export function createFrameLoop(deps: FrameDeps) {
  const { renderer, scene, camera, controls, layout, obstacles, wrapSeat, dashboardBars, labels, screenHint, markers, areaMarkers, botSys, workstation, walker, camRig, place, hide, updateRemotePresences, updateTour, updateWalker, liveWalkTarget, walkCfg, opts, stepMicroSim, updateBot, clearMicroAll, frameState } = deps;
  const { bots, botById, movementPreset, enableMicroSim, returnedWalkIds, tourGuest, tourPosition } = botSys;
  const { size } = camRig;

  const hintAt = new THREE.Vector3();
  const tourCameraTarget = new THREE.Vector3();
  let raf = 0;
  let last = performance.now();
  let lastMinute = -1;

  function frame(now: number) {
    if (botSys.disposed) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const t = now / 1000;

    const sim = opts.getSim();
    const ctx = opts.getCtx();
    const initialLoad = lastMinute < 0;
    const delta = Math.abs(sim.minute - lastMinute);
    const timeJumped = !initialLoad && delta > 3 && delta < 1437;
    lastMinute = sim.minute;
    const walk =
      sim.speed <= 0
        ? 0
        : 2.4 * Math.min(2.4, Math.pow(Math.max(1, sim.speed), 0.16)) * movementPreset.walkScale;

    if (timeJumped) {
      clearMicroAll();
    } else if (enableMicroSim && !initialLoad && sim.speed > 0) {
      const microScale =
        sim.speed > 1 ? Math.min(2.2, 0.9 + Math.log10(sim.speed) * 0.65) : 1;
      stepMicroSim(sim.minute, ctx, dt * microScale);
    }

    const live = ctx.liveWalk && !ctx.liveWalk.returning && sim.minute >= ctx.liveWalk.startedAt && sim.minute < ctx.liveWalk.until
      ? ctx.liveWalk
      : null;
    if (live && live.id !== botSys.liveWalkId) {
      botSys.liveWalkId = live.id;
      botSys.liveWalkIndex = 0;
    } else if (!live) {
      botSys.liveWalkId = null;
      botSys.liveWalkIndex = 0;
    }
    if (live && botSys.liveWalkIndex < live.waypoints.length - 1) {
      const group = live.participantIds.map((id) => botById.get(id)).filter((bot): bot is Bot => Boolean(bot));
      const blocked = group.some((bot) => {
        const target = liveWalkTarget(live, bot.agent.id, botSys.liveWalkIndex);
        const key = `${target[0]},${target[1]},0`;
        return bot.blockedDestKey === key;
      });
      const gathered = group.length === live.participantIds.length && group.every((bot) => {
        const target = liveWalkTarget(live, bot.agent.id, botSys.liveWalkIndex);
        return Math.hypot(bot.pos[0] - target[0], bot.pos[1] - target[1]) < 0.75;
      });
      if (blocked || gathered) botSys.liveWalkIndex++;
    }

    updateTour(dt, t);
    updateWalker(dt, t);
    updateRemotePresences(dt, t);
    if (walker && workstation?.onPresenceTick) {
      const companion = workstation ? botById.get(workstation.agentId) : undefined;
      workstation.onPresenceTick({
        x: Math.round(walker.pos[0] * 1000) / 1000,
        z: Math.round(walker.pos[1] * 1000) / 1000,
        yaw: Math.round(walker.yaw * 1000) / 1000,
        moving: walker.moving,
        botX: Math.round((companion?.group.position.x ?? walker.pos[0]) * 1000) / 1000,
        botZ: Math.round((companion?.group.position.z ?? walker.pos[1]) * 1000) / 1000,
        botYaw: Math.round((companion ? companion.group.rotation.y : walker.yaw) * 1000) / 1000,
      });
    }
    if ((tourGuest && opts.tour) || walker) {
      const input = walker && walkCfg ? walkCfg.inputRef.current : opts.tour!.inputRef.current;
      const anchor = walker ? walker.pos : tourPosition;
      const yaw = walker ? walker.yaw : botSys.tourYaw;
      const forwardX = Math.sin(yaw);
      const forwardZ = Math.cos(yaw);
      if (input.view === "first") {
        camera.position.set(anchor[0], 1.58, anchor[1]);
        tourCameraTarget.set(anchor[0] + forwardX, 1.58, anchor[1] + forwardZ);
      } else {
        tourCameraTarget.set(anchor[0], 1.0, anchor[1]);
        const desired = new THREE.Vector3(
          anchor[0] - forwardX * 7.5,
          4.4,
          anchor[1] - forwardZ * 7.5,
        );
        camera.position.lerp(desired, 1 - Math.exp(-dt * 5));
      }
      camera.lookAt(tourCameraTarget);
      controls.target.copy(tourCameraTarget);
    }

    if (!tourGuest && !walker) {
      if (camRig.fly) {
        const k = 1 - Math.exp(-dt * 4.5);
        controls.target.lerp(camRig.fly.target, k);
        camera.position.lerp(camRig.fly.pos, k);
        if (camera.position.distanceTo(camRig.fly.pos) < 0.04) camRig.fly = null;
      }
      controls.update();
      controls.target.x = Math.max(-28, Math.min(28, controls.target.x));
      controls.target.z = Math.max(-20, Math.min(22, controls.target.z));
      controls.target.y = 0;
    }
    camera.updateMatrixWorld();

    const dist = camera.position.distanceTo(controls.target);
    const pxPerUnit = size.h / (2 * dist * Math.tan((camera.fov * Math.PI) / 360));
    frameState.compactMode = pxPerUnit < 12;
    const compact = frameState.compactMode ? "1" : "0";
    if (labels.dataset.compact !== compact) labels.dataset.compact = compact;

    for (const b of bots) updateBot(b, sim.minute, ctx, initialLoad, timeJumped, walk, sim.speed, dt, t);

    // Keep bots out of each other's personal space after everyone has moved. The pass is
    // bounded per frame, so a collision eases apart instead of teleporting through a wall.
    const crowd = bots
      .filter((b) => b.group.visible)
      .map((b) => ({ id: b.agent.id, x: b.pos[0], z: b.pos[1], movable: b.movable }));
    if (walker) crowd.push({ id: -1, x: walker.pos[0], z: walker.pos[1], movable: false });
    if (crowd.length > 1) {
      for (const body of separateBodies(crowd, BOT_MIN_DISTANCE, 0.08)) {
        const b = botById.get(body.id);
        if (!b) continue;
        if (Math.abs(body.x - b.pos[0]) + Math.abs(body.z - b.pos[1]) < 1e-4) continue;
        b.pos = [body.x, body.z];
        b.group.position.set(body.x, 0, body.z);
      }
    }

    clampOfficeBotBodies(bots, obstacles.structural, BOT_WALL_CLEARANCE);
    const returningWalk = ctx.liveWalk?.returning ? ctx.liveWalk : null;
    if (returningWalk && !returnedWalkIds.has(returningWalk.id)) {
      const group = returningWalk.participantIds.map((id) => botById.get(id)).filter((bot): bot is Bot => Boolean(bot));
      const returned = group.length === returningWalk.participantIds.length && group.every((bot) => {
        const override = layout.desks[String(bot.agent.id)];
        const seat = override
          ? { x: override.x, z: override.z }
          : slotSeat(layout, bot.agent.room, bot.agent.deskIndex) ?? wrapSeat(bot.agent);
        return Boolean(seat && bot.path.length === 0 && Math.hypot(bot.pos[0] - seat.x, bot.pos[1] - seat.z) < 0.55);
      });
      if (returned) {
        returnedWalkIds.add(returningWalk.id);
        opts.onWalkReturned?.(returningWalk.id);
      }
    }
    for (const [index, bar] of dashboardBars.entries()) {
      bar.scale.y = 0.72 + 0.38 * (0.5 + 0.5 * Math.sin(t * 2.2 + index * 0.9));
    }

    for (const m of markers) {
      if (!m.room.marker) continue;
      // When zoomed far out, the concierge and guard call-outs stand in for the reception marker.
      if (frameState.compactMode && m.room.key === "lobby") {
        hide(m.el);
        continue;
      }
      place(m.el, m.room.marker[0], 0.1, m.room.marker[1], "center");
      const active = m.room.key === camRig.activeRoom ? "1" : "0";
      if (m.el.dataset.active !== active) m.el.dataset.active = active;
    }
    for (const marker of areaMarkers) {
      place(marker.el, marker.x, 0.1, marker.z, "center");
      const active = marker.id === camRig.activeRoom ? "1" : "0";
      if (marker.el.dataset.active !== active) marker.el.dataset.active = active;
    }

    if (screenHint) {
      if (camRig.hoverScreen) {
        camRig.hoverScreen.getWorldPosition(hintAt);
        place(screenHint, hintAt.x, hintAt.y + 1, hintAt.z, "above");
      } else {
        hide(screenHint);
      }
    }

    renderer.render(scene, camera);
  }
  return {
    start() {
      raf = requestAnimationFrame(frame);
    },
    stop() {
      cancelAnimationFrame(raf);
    },
  };
}
