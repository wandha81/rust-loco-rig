import * as THREE from "three";
import {
  EDITABLE_ROOMS,
  ROOMS,
  normalizeWalls,
  objectScreenHref,
  type EditableRoomKey,
  type OfficeLayoutConfig,
  type WallKind,
} from "@/features/workspace";
import type { createBuildingHelpers } from "./scene-building";
import { createScreenHitMesh } from "./scene-pick";
import { C } from "./scene-palette";
import type { OfficeOptions } from "./scene-types";

interface PersistedDeps {
  root: THREE.Group;
  host: HTMLElement;
  layout: OfficeLayoutConfig;
  opts: OfficeOptions;
  hasRoomEdits: boolean;
  agentDeskGroups: Map<number, THREE.Group>;
  wallSpan: (horizontal: boolean, from: number, to: number, fixed: number, kind: WallKind, height: number) => void;
  ground: THREE.Mesh;
  helpers: ReturnType<typeof createBuildingHelpers>;
}

/**
 * Applies persisted room transforms (moved/scaled room groups, rebuilt walls)
 * and places user-saved desks, screen objects, and decorations. Extracted
 * verbatim from scene.ts createOffice (slice 4u stage 3); the dashboard bars
 * and screen hit meshes are returned for the interaction/tick sections.
 */
export function buildPersistedFurniture(deps: PersistedDeps) {
  const { root, host, layout, opts, hasRoomEdits, agentDeskGroups, wallSpan, ground, helpers } = deps;
  const { box, cyl, pickMat, plant, tree, planter, roundTable, sofa, roomDesks, textPlane } = helpers;

  /* ---------- persisted room transforms + user-placed furniture ---------- */

  if (hasRoomEdits) {
    const roomGroups = new Map<EditableRoomKey, THREE.Group>();
    for (const key of EDITABLE_ROOMS) {
      const rect = ROOMS[key].rect!;
      const target = layout.rooms[key];
      const sx = target.width / (rect[2] - rect[0]);
      const sz = target.depth / (rect[3] - rect[1]);
      const group = new THREE.Group();
      group.position.set(target.x - sx * ((rect[0] + rect[2]) / 2), 0, target.z - sz * ((rect[1] + rect[3]) / 2));
      group.scale.set(sx, 1, sz);
      root.add(group);
      roomGroups.set(key, group);
    }
    const roomGroupSet = new Set(roomGroups.values());
    for (const child of [...root.children]) {
      if (child === ground || child.userData.layoutIgnore || child.userData.layoutWall || roomGroupSet.has(child as THREE.Group)) continue;
      let key = typeof child.userData.layoutRoom === "string" && EDITABLE_ROOMS.includes(child.userData.layoutRoom as EditableRoomKey)
        ? child.userData.layoutRoom as EditableRoomKey
        : null;
      if (!key) {
        const x = child.position.x;
        const z = child.position.z;
        const candidates = EDITABLE_ROOMS.flatMap((candidate) => {
          const rect = ROOMS[candidate].rect!;
          if (x < rect[0] - 0.25 || x > rect[2] + 0.25 || z < rect[1] - 0.25 || z > rect[3] + 0.25) return [];
          const cx = (rect[0] + rect[2]) / 2;
          const cz = (rect[1] + rect[3]) / 2;
          return [{ key: candidate, d: Math.hypot((x - cx) / (rect[2] - rect[0]), (z - cz) / (rect[3] - rect[1])) }];
        }).sort((a, b) => a.d - b.d);
        key = candidates[0]?.key ?? null;
      }
      if (!key) continue;
      root.remove(child);
      roomGroups.get(key)!.add(child);
    }

    // Replace fixed partition lines with room boundaries matching the edited rectangles.
    for (const child of root.children) if (child.userData.layoutWall) child.visible = false;
    for (const key of EDITABLE_ROOMS) {
      const r = layout.rooms[key];
      const left = r.x - r.width / 2;
      const right = r.x + r.width / 2;
      const top = r.z - r.depth / 2;
      const bottom = r.z + r.depth / 2;
      const doorGap = Math.min(1.8, r.width * 0.3);
      const doorX = r.x + r.doorOffset * r.width;
      const doorZ = ["employees", "lobby", "cafeteria", "restaurant"].includes(key) ? top : bottom;
      const edgeY = 0.53;
      const kinds = normalizeWalls(layout.wallKinds?.[key]);
      for (const [side, edgeZ] of [["north", top], ["south", bottom]] as const) {
        const gaps: [number, number][] = [];
        if (edgeZ === doorZ) gaps.push([doorX - doorGap / 2, doorX + doorGap / 2]);
        if (key === "lobby" && edgeZ === bottom) gaps.push([2 - 1.3, 2 + 1.3]);
        if (key === "cafeteria" && edgeZ === bottom && 9.5 >= left && 9.5 <= right) gaps.push([9.5 - 0.95, 9.5 + 0.95]);
        gaps.sort((a, b) => a[0] - b[0]);
        let cursor = left;
        for (const [gapStart, gapEnd] of gaps) {
          const start = Math.max(left, gapStart);
          const end = Math.min(right, gapEnd);
          wallSpan(true, cursor, start, edgeZ, kinds[side], edgeY);
          cursor = Math.max(cursor, end);
        }
        wallSpan(true, cursor, right, edgeZ, kinds[side], edgeY);
      }
      wallSpan(false, top, bottom, left, kinds.west, edgeY);
      wallSpan(false, top, bottom, right, kinds.east, edgeY);
    }
  }

  // User-added rooms are standalone spaces with a visible floor, walls, and a doorway.
  for (const room of layout.customRooms ?? []) {
    const left = room.x - room.width / 2;
    const right = room.x + room.width / 2;
    const top = room.z - room.depth / 2;
    const bottom = room.z + room.depth / 2;
    box(root, room.width, 0.025, room.depth, 0xdce8e2, room.x, 0.018, room.z, false);
    const wallY = 0.52;
    const halfGap = Math.min(0.9, (room.doorSide === "east" || room.doorSide === "west" ? room.depth : room.width) * 0.15);
    const center = room.doorSide === "east" || room.doorSide === "west" ? room.z + room.doorOffset * room.depth : room.x + room.doorOffset * room.width;
    const kinds = normalizeWalls(room.walls);
    const horizontal = (z: number, door: boolean, kind: WallKind) => {
      const cuts: [number, number][] = door ? [[center - halfGap, center + halfGap]] : [];
      let cursor = left;
      for (const [a, b] of cuts) {
        wallSpan(true, cursor, Math.max(cursor, a), z, kind, wallY);
        cursor = b;
      }
      wallSpan(true, cursor, right, z, kind, wallY);
    };
    const vertical = (x: number, door: boolean, kind: WallKind) => {
      const cuts: [number, number][] = door ? [[center - halfGap, center + halfGap]] : [];
      let cursor = top;
      for (const [a, b] of cuts) {
        wallSpan(false, cursor, Math.max(cursor, a), x, kind, wallY);
        cursor = b;
      }
      wallSpan(false, cursor, bottom, x, kind, wallY);
    };
    horizontal(top, room.doorSide === "north", kinds.north);
    horizontal(bottom, room.doorSide === "south", kinds.south);
    vertical(left, room.doorSide === "west", kinds.west);
    vertical(right, room.doorSide === "east", kinds.east);
    const sign = textPlane(room.name.slice(0, 24), Math.min(4.5, room.width * 0.7), 0.6, "#f8fcfa", "#17392d");
    sign.position.set(room.x, 1.35, room.z);
    sign.rotation.x = -Math.PI / 2;
    root.add(sign);
  }
  for (const room of layout.customRooms ?? []) {
    roomDesks(room.id, 1.5);
  }

  for (const [id, placement] of Object.entries(layout.desks)) {
    const deskGroup = agentDeskGroups.get(Number(id));
    if (!deskGroup) continue;
    root.attach(deskGroup);
    deskGroup.position.set(placement.x, 0, placement.z);
    deskGroup.rotation.y = (placement.rotation * Math.PI) / 180;
    deskGroup.scale.set(1, 1, 1);
  }

  const dashboardBars: THREE.Mesh[] = [];
  /** Invisible click targets over each dashboard screen; only filled when the host navigates. */
  const screenHits: THREE.Mesh[] = [];
  for (const item of layout.objects) {
    const room = layout.rooms[item.room as EditableRoomKey] ?? layout.customRooms.find((entry) => entry.id === item.room);
    if (!room) continue;
    const x = room.x + item.x * room.width;
    const z = room.z + item.z * room.depth;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = (item.rotation * Math.PI) / 180;
    root.add(g);
    const itemBox = (w: number, h: number, d: number, color: number, px: number, py: number, pz: number) => box(g, w, h, d, color, px, py, pz);
    const itemCyl = (radius: number, h: number, color: number, px: number, py: number, pz: number) => cyl(g, radius, radius, h, color, px, py, pz, false, 18);

    if (item.type === "large_tv") {
      itemBox(3.2, 1.9, 0.16, C.dark, 0, 2.0, 0);
      itemBox(2.92, 1.62, 0.025, 0x193c33, 0, 2.02, 0.095);
      itemBox(0.12, 0.82, 0.12, C.ink, 0, 0.48, 0);
      itemBox(0.9, 0.08, 0.56, C.woodDark, 0, 0.08, 0);
      for (let i = 0; i < 5; i++) {
        const bar = itemBox(0.24, 0.32 + i * 0.08, 0.025, [C.mint, C.lake, C.sun, C.clay, C.mint][i], -1.04 + i * 0.42, 1.62, 0.125);
        bar.userData.dashboardIndex = i;
        dashboardBars.push(bar);
      }
      itemBox(1.22, 0.06, 0.025, C.white, 0.72, 2.48, 0.125);
      itemBox(1.02, 0.045, 0.025, C.mintSoft, 0.82, 2.25, 0.125);
      if (opts.onPickScreen) {
        const hit = createScreenHitMesh(objectScreenHref(item), pickMat);
        g.add(hit);
        screenHits.push(hit);
      }
    } else if (item.type === "round_table") {
      itemCyl(0.85, 0.12, C.wood, 0, 0.76, 0);
      itemCyl(0.1, 0.72, C.woodDark, 0, 0.36, 0);
    } else if (item.type === "rectangular_table" || item.type === "conference_table") {
      const width = item.type === "conference_table" ? 3.0 : 1.6;
      const depth = item.type === "conference_table" ? 1.35 : 0.9;
      itemBox(width, 0.12, depth, C.wood, 0, 0.76, 0);
      for (const [dx, dz] of [[-width / 2 + 0.12, -depth / 2 + 0.12], [width / 2 - 0.12, -depth / 2 + 0.12], [-width / 2 + 0.12, depth / 2 - 0.12], [width / 2 - 0.12, depth / 2 - 0.12]]) itemBox(0.1, 0.72, 0.1, C.woodDark, dx, 0.36, dz);
    } else if (item.type === "chair") {
      itemBox(0.66, 0.14, 0.66, C.teal, 0, 0.52, 0);
      itemBox(0.66, 0.66, 0.14, C.teal, 0, 0.88, -0.26);
      for (const dx of [-0.24, 0.24]) for (const dz of [-0.23, 0.23]) itemBox(0.07, 0.48, 0.07, C.dark, dx, 0.24, dz);
    } else if (item.type === "laptop") {
      itemBox(0.9, 0.05, 0.65, C.dark, 0, 0.46, 0.12);
      itemBox(0.84, 0.55, 0.06, C.navy, 0, 0.75, -0.18);
      itemBox(0.72, 0.42, 0.02, C.mint, 0, 0.76, -0.14);
    } else if (item.type === "computer") {
      itemBox(1.05, 0.06, 0.58, C.wood, 0, 0.58, 0.18);
      itemBox(0.9, 0.72, 0.08, C.dark, 0, 1.12, -0.1);
      itemBox(0.78, 0.58, 0.025, C.mint, 0, 1.13, -0.05);
      itemBox(0.42, 0.34, 0.44, C.navy, -0.58, 0.28, -0.06);
    }
  }

  for (const decoration of layout.decorations ?? []) {
    const group = new THREE.Group();
    group.position.set(decoration.x, 0, decoration.z);
    group.rotation.y = (decoration.rotation * Math.PI) / 180;
    group.scale.setScalar(decoration.scale);
    group.userData.layoutIgnore = true;
    root.add(group);
    if (decoration.type === "plant") plant(group);
    else if (decoration.type === "tree") tree(group);
    else if (decoration.type === "planter") planter(group);
    else if (decoration.type === "sofa") sofa(group);
    else roundTable(group);
  }

  return { dashboardBars, screenHits };
}
