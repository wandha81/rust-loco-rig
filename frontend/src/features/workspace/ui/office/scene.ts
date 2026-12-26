import * as THREE from "three";
import { ROOMS, defaultOfficeLayout } from "@/features/workspace";
import { createBuildingHelpers } from "./scene-building";
import { buildOfficeFurniture } from "./scene-furniture";
import { buildOfficeLabels, createLabelPlacer } from "./scene-labels";
import { buildPersistedFurniture } from "./scene-persisted";
import { buildOfficeShell } from "./scene-shell";
import { createOfficeBots } from "./scene-bots";
import { createCameraRig } from "./scene-camera";
import { createPresence } from "./scene-presence";
import { createEmployeeWalk } from "./scene-walk";
import { createWorkstation } from "./scene-workstation";
import { createScreenHitMesh, resolvePick, screenHintLabel, type ScenePick } from "./scene-pick";
import type { OfficeApi, OfficeOptions, OfficeTourOptions, OfficeWorkstationOptions, RemotePresence, TourInput } from "./scene-types";
import { createOfficeStage, createLayoutContext } from "./scene-setup";
import { createMicroSim } from "./scene-micro-sim";
import { createBotUpdater } from "./scene-bot-update";
import { createFrameLoop } from "./scene-frame";

export { createScreenHitMesh, resolvePick, screenHintLabel };
export type { OfficeApi, OfficeOptions, OfficeTourOptions, OfficeWorkstationOptions, RemotePresence, ScenePick, TourInput };

export function createOffice(host: HTMLElement, opts: OfficeOptions): OfficeApi {
  // Walk mode is known up front so camera and controls can be configured before the scene builds.
  const walkCfg = opts.workstation?.walk ?? null;
  const reduced = opts.reducedMotion;

  const { renderer, scene, camera, controls } = createOfficeStage(host, opts, walkCfg);

  /* ---------- building helpers ---------- */

  const root = new THREE.Group();
  scene.add(root);
  const layout = opts.layout ?? defaultOfficeLayout();
  const { routeOffice, obstacles, roomSeats, wrapSeat, agentDeskGroups, hasRoomEdits, roomBoundsFor, transformPoint } =
    createLayoutContext(layout, opts);
  const helpers = createBuildingHelpers({ root, agents: opts.agents, agentDeskGroups, roomSeats });
  const { M, glow, pickMat, box, cyl, plant, tree, planter, roundTable, sofa, roomDesks, textPlane, screens } = helpers;
  const { themeObserver, wallSpan, ground } = buildOfficeShell({ root, scene, layout, helpers });
  buildOfficeFurniture({ root, opts, agentDeskGroups, helpers });
  const { dashboardBars, screenHits } =
    buildPersistedFurniture({ root, host, layout, opts, hasRoomEdits, agentDeskGroups, wallSpan, ground, helpers });
  const { labels, screenHint, markers, areaMarkers } = buildOfficeLabels({ host, layout, opts, transformPoint });
  const botSys = createOfficeBots({ root, layout, labels, opts, helpers });
  const {
    ranks,
    botGlbPool,
    movement,
    movementPreset,
    alwaysOn,
    enableMicroSim,
    loadBotModel,
    bots,
    botById,
    returnedWalkIds,
    tourGuest,
    tourPosition,
  } = botSys;
  const wsSys = createWorkstation({ root, layout, opts, walkCfg, wrapSeat, helpers });
  const { workstation, workSpot, employeeGuest, employeeGuestInner, walker, firstNameOf } = wsSys;
  const camRig = createCameraRig({ host, renderer, camera, controls, opts, reduced, screenHits, screenHint, botSys, workSpot, walker });
  const { size, homeDir, homeTarget, homeDistance, flyTo, observer, onDown, onUp, onMove, onLeave } = camRig;
  const { place, hide } = createLabelPlacer({ camera, size });
  const { presenceBotTargets, syncRemotePresences, updateRemotePresences, setTourKey, updateTour } = createPresence({
    root,
    labels,
    layout,
    opts,
    reduced,
    routeOffice,
    helpers,
    firstNameOf,
    place,
    botSys,
  });
  const { updateWalker, liveWalkTarget } = createEmployeeWalk({ walker, walkCfg, employeeGuest, employeeGuestInner, reduced, routeOffice });

  /* ---------- frame loop ---------- */



  const frameState = { compactMode: false };
  const { stepMicroSim, clearMicroAll } = createMicroSim({
    botSys, camRig, routeOffice, transformPoint, presenceBotTargets, workstation, walker, opts,
  });
  const { updateBot } = createBotUpdater({
    layout, routeOffice, obstacles, wrapSeat, roomBoundsFor, transformPoint, botSys, camRig,
    firstNameOf, place, hide, presenceBotTargets, liveWalkTarget, workstation, walker, walkCfg,
    reduced, opts, frameState,
  });
  const frameLoop = createFrameLoop({
    renderer, scene, camera, controls, layout, obstacles, wrapSeat, dashboardBars, labels,
    screenHint, markers, areaMarkers, botSys, workstation, walker, camRig, place, hide,
    updateRemotePresences, updateTour, updateWalker, liveWalkTarget, walkCfg, opts,
    stepMicroSim, updateBot, clearMicroAll, frameState,
  });
  frameLoop.start();

  return {
    dispose() {
      botSys.disposed = true;
      frameLoop.stop();
      observer.disconnect();
      themeObserver.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("pointermove", onMove);
      renderer.domElement.removeEventListener("pointerleave", onLeave);
      if (opts.tour) {
        for (const key of ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"]) setTourKey(key, false);
      }
      if (walkCfg) {
        const input = walkCfg.inputRef.current;
        input.forward = input.backward = input.left = input.right = input.turnLeft = input.turnRight = false;
      }
      controls.dispose();
      botSys.tourGuestGlb?.disposeInstance();
      for (const b of bots) b.glbInstance?.disposeInstance();
      botGlbPool.dispose();
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of list) {
          const map = (m as THREE.MeshBasicMaterial).map;
          if (map) map.dispose();
          m.dispose();
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
      labels.remove();
    },
    setSelected(id) {
      camRig.selectedId = id;
    },
    setActiveRoom(key) {
      camRig.activeRoom = key;
    },
    setChattingAgent(id) {
      botSys.chattingAgentId = id;
    },
    setBotModels(overrides) {
      botSys.modelOverrides = overrides;
      for (const b of bots) loadBotModel(b);
    },
    focusRoom(key) {
      const room = ROOMS[key];
      if (!room) return;
      const p = room.marker ?? [room.stand[0]?.x ?? 0, room.stand[0]?.z ?? 0];
      const focus = transformPoint(key, p[0], p[1]);
      flyTo(new THREE.Vector3(focus[0], 0, focus[1]), room.focusDist, homeDir());
    },
    focusArea(id) {
      const room = (layout.customRooms ?? []).find((entry) => entry.id === id);
      if (!room) return;
      flyTo(new THREE.Vector3(room.x, 0, room.z), Math.max(20, Math.max(room.width, room.depth) * 3), homeDir());
    },
    focusAgent(id) {
      const b = botById.get(id);
      if (!b) return;
      if (!b.group.visible) {
        flyTo(new THREE.Vector3(2, 0, 9), 22, homeDir());
        return;
      }
      flyTo(new THREE.Vector3(b.pos[0], 0, b.pos[1]), 20, homeDir());
    },
    resetView() {
      if (workSpot) {
        const fx = Math.sin(workSpot.face);
        const fz = Math.cos(workSpot.face);
        flyTo(new THREE.Vector3(workSpot.x, 0.85, workSpot.z), 2.4, new THREE.Vector3(-fx, 0.75, -fz).normalize());
        return;
      }
      flyTo(homeTarget().clone(), homeDistance(), homeDir());
    },
    zoom(factor) {
      const offset = camera.position.clone().sub(controls.target);
      const dist = Math.max(controls.minDistance, Math.min(controls.maxDistance, offset.length() * factor));
      camRig.fly = null;
      camera.position.copy(controls.target).add(offset.normalize().multiplyScalar(dist));
    },
    setRemotePresences(list) {
      syncRemotePresences(list);
    },
  };
}
