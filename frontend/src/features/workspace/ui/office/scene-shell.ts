import * as THREE from "three";
import {
  EDITABLE_ROOMS,
  ROOMS,
  WALLS,
  type EditableRoomKey,
  type OfficeLayoutConfig,
  type WallKind,
} from "@/features/workspace";
import type { createBuildingHelpers, Paint } from "./scene-building";
import { C, WALL_H, WALL_T } from "./scene-palette";

interface ShellDeps {
  root: THREE.Group;
  scene: THREE.Scene;
  layout: OfficeLayoutConfig;
  helpers: ReturnType<typeof createBuildingHelpers>;
}

/**
 * Builds the office shell: theme-synced ground, slabs, room floors, glass
 * walls, and layout-defined walls. Extracted verbatim from scene.ts
 * createOffice (slice 4u stage 3); `wallSpan`/`ground` feed the persisted
 * pass, and `themeObserver` is disconnected on dispose.
 */
export function buildOfficeShell(deps: ShellDeps) {
  const { root, scene, layout, helpers } = deps;
  const { M, box } = helpers;

  /* ---------- shell: ground, slab, floors, walls ---------- */

  const ground = new THREE.Mesh(new THREE.CircleGeometry(110, 72), M(C.ground));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.2;
  ground.receiveShadow = true;
  ground.userData.layoutIgnore = true;
  root.add(ground);

  // Match the scene's surroundings to the selected UI palette without rebuilding the office.
  const syncSceneTheme = () => {
    const html = document.documentElement;
    const hue = Number.parseFloat(html.style.getPropertyValue("--theme-hue")) || 0;
    const dark = html.dataset.theme !== "light" && html.dataset.theme !== "custom";
    const bg = new THREE.Color().setHSL(hue / 360, dark ? 0.25 : 0.35, dark ? 0.16 : 0.92);
    const floor = new THREE.Color().setHSL(hue / 360, dark ? 0.2 : 0.25, dark ? 0.22 : 0.85);
    (scene.background as THREE.Color).copy(bg);
    (scene.fog as THREE.Fog).color.copy(bg);
    ground.material.color.copy(floor);
  };
  syncSceneTheme();
  const themeObserver = new MutationObserver(syncSceneTheme);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "style"] });

  for (const slab of [
    box(root, 40.6, 0.2, 22.6, C.slab, 0, -0.1, -2, false),
    box(root, 3.4, 0.2, 11, C.stone, 2, -0.1, 14.8, false),
    box(root, 7, 0.2, 3.2, C.stone, 2.6, -0.1, 10.9, false),
    box(root, 8.4, 0.2, 5.4, 0xe3d3b8, 11, -0.1, 12, false),
  ]) slab.userData.layoutIgnore = true;

  for (const room of Object.values(ROOMS)) {
    if (!room.rect) continue;
    const [x0, z0, x1, z1] = room.rect;
    const floor = box(root, x1 - x0, 0.02, z1 - z0, room.floor, (x0 + x1) / 2, 0.011, (z0 + z1) / 2, false);
    if (EDITABLE_ROOMS.includes(room.key as EditableRoomKey)) floor.userData.layoutRoom = room.key;
  }

  for (const room of layout.customRooms ?? []) {
    const floor = box(root, room.width, 0.02, room.depth, 0xdfeaf4, room.x, 0.011, room.z, false);
    floor.userData.layoutIgnore = true;
  }

  const glass = new THREE.MeshStandardMaterial({
    color: 0xbfe9d6,
    transparent: true,
    opacity: 0.2,
    roughness: 0.15,
    depthWrite: false,
  });
  /** Glazing used for the window band in a solid wall: a little more opaque so it reads as a window. */
  const windowGlass = new THREE.MeshStandardMaterial({
    color: 0xd8f0ff,
    transparent: true,
    opacity: 0.42,
    roughness: 0.1,
    metalness: 0.05,
    depthWrite: false,
  });
  const frameMat = M(0xf2f7f4);

  /**
   * Draws one room wall span with its chosen finish.
   * - solid: full-height wall with a cap.
   * - window: solid sill and header with a glazed band between them.
   * - glass: a low sill and a glass panel up to the cap, so the room stays visually open.
   */
  const wallSpan = (horizontal: boolean, from: number, to: number, fixed: number, kind: WallKind, height: number) => {
    const len = to - from;
    if (len <= 0.08) return;
    const mid = (from + to) / 2;
    const put = (w: number, h: number, d: number, material: Paint, y: number, cast = true) =>
      horizontal ? box(root, w, h, d, material, mid, y, fixed, cast) : box(root, d, h, w, material, fixed, y, mid, cast);
    if (kind === "solid") {
      put(len, height * 2, WALL_T, C.wall, height / 2);
      put(len, 0.05, WALL_T + 0.04, C.cap, height + 0.025, false);
      return;
    }
    if (kind === "glass") {
      put(len, 0.42, WALL_T, C.wall, 0.21);
      put(len, height * 2 - 0.58, 0.05, glass, 0.58 + (height * 2 - 0.58) / 2, false);
      put(len, 0.05, WALL_T + 0.04, C.cap, height + 0.025, false);
      put(0.07, height * 2 - 0.52, WALL_T * 0.8, frameMat, 0.58 + (height * 2 - 0.58) / 2, false);
      return;
    }
    // window: sill below, glazed band, header above.
    const sill = 0.42;
    const header = height * 2 - 0.12;
    put(len, sill, WALL_T, C.wall, sill / 2);
    put(len, header - sill, 0.05, windowGlass, sill + (header - sill) / 2, false);
    put(len, 0.12, WALL_T, C.wall, header + 0.06);
    put(len, 0.05, WALL_T + 0.04, C.cap, height + 0.025, false);
    const mullions = Math.max(1, Math.round(len / 2.2));
    for (let i = 0; i <= mullions; i++) {
      const at = from + (len * i) / mullions;
      if (horizontal) box(root, 0.05, header - sill, WALL_T * 0.7, frameMat, at, sill + (header - sill) / 2, fixed, false);
      else box(root, WALL_T * 0.7, header - sill, 0.05, frameMat, fixed, sill + (header - sill) / 2, at, false);
    }
  };

  const markWall = (mesh: THREE.Mesh) => {
    mesh.userData.layoutWall = true;
    return mesh;
  };

  for (const w of WALLS) {
    const gaps = [...(w.gaps ?? [])].sort((a, b) => a[0] - b[0]);
    const segs: [number, number][] = [];
    let cursor = w.from;
    for (const [c, width] of gaps) {
      segs.push([cursor, c - width / 2]);
      cursor = c + width / 2;
    }
    segs.push([cursor, w.to]);
    for (const [a, b] of segs) {
      const len = b - a;
      if (len < 0.05) continue;
      const mid = (a + b) / 2;
      if (w.axis === "x") {
        markWall(box(root, len + WALL_T, WALL_H, WALL_T, C.wall, mid, WALL_H / 2, w.at));
        markWall(box(root, len + WALL_T, 0.05, WALL_T + 0.05, C.cap, mid, WALL_H + 0.025, w.at, false));
        if (w.glass) markWall(box(root, len, 0.95, 0.04, glass, mid, WALL_H + 0.525, w.at, false));
      } else {
        markWall(box(root, WALL_T, WALL_H, len + WALL_T, C.wall, w.at, WALL_H / 2, mid));
        markWall(box(root, WALL_T + 0.05, 0.05, len + WALL_T, C.cap, w.at, WALL_H + 0.025, mid, false));
      }
    }
  }

  return { themeObserver, wallSpan, ground };
}
