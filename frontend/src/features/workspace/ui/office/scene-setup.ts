/**
 * Office stage + layout context (extracted from `scene.ts`): renderer/scene/
 * camera/controls/lights creation and the layout-derived routing/seat/bounds
 * helpers resolved once from the floorplan.
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { ROOMS, EDITABLE_ROOMS, workstationRoomKeys, isWorkstationRoom, worldSlots, type Pt, type Spot, type EditableRoomKey, type OfficeLayoutConfig } from "@/features/workspace";
import type { TourAgentDTO } from "@/features/agents";
import { type RoomBounds } from "@/features/workspace";
import { buildOfficeRouter, officeObstacleWorld } from "@/features/workspace/ui/office/routing";
import { C } from "./scene-palette";
import type { OfficeOptions, OfficeWorkstationOptions } from "./scene-types";

export function createOfficeStage(host: HTMLElement, opts: OfficeOptions, walkCfg: NonNullable<OfficeWorkstationOptions["walk"]> | null) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.setAttribute("aria-hidden", "true");
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(C.bg);
  scene.fog = new THREE.Fog(C.bg, 95, 200);

  const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 400);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.09;
  controls.minDistance = 9;
  controls.maxDistance = 125;
  controls.minPolarAngle = 0.12;
  controls.maxPolarAngle = 1.36;
  controls.screenSpacePanning = false;
  controls.zoomSpeed = 0.9;
  if (opts.tour || walkCfg) {
    controls.enabled = false;
    renderer.domElement.tabIndex = 0;
    renderer.domElement.style.outline = "none";
  }

  scene.add(new THREE.HemisphereLight(0xffffff, 0xcfe3d8, 1.55));
  const sun = new THREE.DirectionalLight(0xfff6e8, 2.1);
  sun.position.set(-22, 38, 18);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -38;
  sun.shadow.camera.right = 38;
  sun.shadow.camera.top = 32;
  sun.shadow.camera.bottom = -32;
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 120;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  return { renderer, scene, camera, controls };
}

export function createLayoutContext(layout: OfficeLayoutConfig, opts: OfficeOptions) {
  const routeOffice = buildOfficeRouter(layout, opts.agents);
  const obstacles = officeObstacleWorld(layout, opts.agents);
  /** Workstation seats per room, resolved once: the slot list is the room's capacity and geometry. */
  const roomSeats = new Map<string, Spot[]>(workstationRoomKeys(layout).map((key) => [key, worldSlots(layout, key)]));
  /**
   * A desk index outside the saved slot list still resolves onto that room's seats (the same
   * wrap-around the built-in lists used), so a bot is never stranded off the floor.
   */
  const wrapSeat = (agent: TourAgentDTO): Spot | null => {
    if (!isWorkstationRoom(layout, agent.room)) return null;
    const list = roomSeats.get(agent.room) ?? [];
    if (!list.length) return null;
    return list[((agent.deskIndex % list.length) + list.length) % list.length];
  };
  const agentDeskGroups = new Map<number, THREE.Group>();
  const hasRoomEdits = EDITABLE_ROOMS.some((key) => {
    const rect = ROOMS[key].rect!;
    const current = layout.rooms[key];
    return Math.abs(current.x - (rect[0] + rect[2]) / 2) > 0.01 || Math.abs(current.z - (rect[1] + rect[3]) / 2) > 0.01 ||
      Math.abs(current.width - (rect[2] - rect[0])) > 0.01 || Math.abs(current.depth - (rect[3] - rect[1])) > 0.01 || Math.abs(current.doorOffset) > 0.001;
  });
  /**
   * A room's live rectangle from the floorplan, never from a hardcoded list. Fixed rooms
   * come from `layout.rooms`; user-added rooms from `layout.customRooms`.
   */
  const roomBoundsFor = (key: string): RoomBounds | null => {
    if (EDITABLE_ROOMS.includes(key as EditableRoomKey)) {
      const room = layout.rooms[key as EditableRoomKey];
      if (room) return { x: room.x, z: room.z, width: room.width, depth: room.depth };
    }
    const custom = (layout.customRooms ?? []).find((room) => room.id === key);
    return custom ? { x: custom.x, z: custom.z, width: custom.width, depth: custom.depth } : null;
  };
  const transformPoint = (roomKey: string, x: number, z: number): Pt => {
    if (!EDITABLE_ROOMS.includes(roomKey as EditableRoomKey)) return [x, z];
    const rect = ROOMS[roomKey].rect!;
    const baseX = (rect[0] + rect[2]) / 2;
    const baseZ = (rect[1] + rect[3]) / 2;
    const baseWidth = rect[2] - rect[0];
    const baseDepth = rect[3] - rect[1];
    const target = layout.rooms[roomKey as EditableRoomKey];
    return [target.x + ((x - baseX) / baseWidth) * target.width, target.z + ((z - baseZ) / baseDepth) * target.depth];
  };
  return { routeOffice, obstacles, roomSeats, wrapSeat, agentDeskGroups, hasRoomEdits, roomBoundsFor, transformPoint };
}
