import * as THREE from "three";
import type { TourAgentDTO } from "@/features/agents";
import type { Spot } from "@/features/workspace";
import { C } from "./scene-palette";

export type Paint = number | THREE.Material;

interface BuildingDeps {
  root: THREE.Group;
  agents: TourAgentDTO[];
  agentDeskGroups: Map<number, THREE.Group>;
  roomSeats: Map<string, Spot[]>;
}

/**
 * Mesh-building helpers for the office scene: material caches (instance-scoped, so
 * dispose stays per-scene), primitive builders, workstation desks and text planes.
 * Extracted verbatim from scene.ts createOffice; closures over root/agents/roomSeats
 * become explicit deps, everything else is unchanged.
 */
export function createBuildingHelpers(deps: BuildingDeps) {
  const { root, agents, agentDeskGroups, roomSeats } = deps;

  const mats = new Map<number, THREE.MeshStandardMaterial>();
  const M = (color: number) => {
    let m = mats.get(color);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.88, metalness: 0 });
      mats.set(color, m);
    }
    return m;
  };
  const leafMats = new Map<number, THREE.MeshStandardMaterial>();
  const leafMat = (color: number) => {
    let m = leafMats.get(color);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.95, flatShading: true });
      leafMats.set(color, m);
    }
    return m;
  };
  const glow = (color: number, intensity = 1) =>
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.5 });

  /** Shared invisible material for pick targets: bot cylinders and dashboard screens. */
  const pickMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });

  const paint = (p: Paint) => (typeof p === "number" ? M(p) : p);

  function box(parent: THREE.Object3D, w: number, h: number, d: number, p: Paint, x: number, y: number, z: number, cast = true) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), paint(p));
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function cyl(parent: THREE.Object3D, rTop: number, rBottom: number, h: number, p: Paint, x: number, y: number, z: number, cast = true, seg = 28) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), paint(p));
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function blob(parent: THREE.Object3D, r: number, color: number, x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), leafMat(color));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function plant(parent: THREE.Object3D) {
    cyl(parent, 0.2, 0.15, 0.34, C.pot, 0, 0.17, 0);
    blob(parent, 0.36, C.leaf, 0, 0.66, 0);
    blob(parent, 0.25, C.leafDark, 0.17, 0.92, -0.06);
    blob(parent, 0.2, C.leaf, -0.16, 0.98, 0.1);
  }

  function tree(parent: THREE.Object3D) {
    cyl(parent, 0.14, 0.2, 1.3, C.woodDark, 0, 0.45, 0, true, 10);
    blob(parent, 1.25, 0x9ccfb6, 0, 1.7, 0);
    blob(parent, 0.9, 0x86c2a6, 0.5, 2.5, -0.3);
    blob(parent, 0.75, 0xa9d8c1, -0.55, 2.3, 0.35);
  }

  function planter(parent: THREE.Object3D) {
    box(parent, 0.5, 0.45, 2.6, C.white, 0, 0.225, 0);
    [-0.9, 0, 0.9].forEach((z, index) => blob(parent, 0.34, index % 2 ? C.leafDark : C.leaf, 0, 0.66, z));
  }

  function roundTable(parent: THREE.Object3D, x = 0, z = 0, radius = 0.6, height = 0.74, top: Paint = C.white) {
    cyl(parent, radius, radius, 0.05, top, x, height, z);
    cyl(parent, 0.06, 0.06, height, 0xcfd9d4, x, height / 2, z, false, 12);
    cyl(parent, 0.26, 0.28, 0.04, 0xcfd9d4, x, 0.02, z, false);
  }

  function sofa(parent: THREE.Object3D) {
    const width = 2.4;
    box(parent, width, 0.36, 0.78, 0xa9dcc6, 0, 0.2, 0);
    box(parent, width, 0.44, 0.18, 0xa9dcc6, 0, 0.58, -0.3);
    box(parent, 0.16, 0.3, 0.78, 0xa9dcc6, -width / 2 + 0.08, 0.5, 0);
    box(parent, 0.16, 0.3, 0.78, 0xa9dcc6, width / 2 - 0.08, 0.5, 0);
  }

  const screens = new Map<string, THREE.MeshStandardMaterial>();
  const laptopTextures = new Map<string, THREE.CanvasTexture>();

  /** Generates a subtle laptop display texture with cyan/violet code stripes for active glow. */
  function laptopScreenTexture(accentHex: string) {
    let tex = laptopTextures.get(accentHex);
    if (tex) return tex;
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 80;
    const ctx2d = canvas.getContext("2d");
    if (ctx2d) {
      ctx2d.fillStyle = accentHex;
      ctx2d.fillRect(0, 0, 128, 80);
      ctx2d.fillStyle = "rgba(15, 23, 42, 0.28)";
      ctx2d.fillRect(0, 0, 128, 12);
      ctx2d.fillStyle = "#e0f2fe";
      ctx2d.fillRect(14, 22, 68, 7);
      ctx2d.fillStyle = "#fde047";
      ctx2d.fillRect(22, 37, 52, 7);
      ctx2d.fillStyle = "#a7f3d0";
      ctx2d.fillRect(14, 52, 62, 7);
    }
    tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    laptopTextures.set(accentHex, tex);
    return tex;
  }

  /**
   * Builds one 4-component workstation centered around the bot's seat origin `(0, 0, 0)` facing `+Z`:
   * 1. Office Desk (desktop, frame, modesty panel, steel legs, side drawer / executive side panels)
   * 2. Office Chair (5-star caster base, pneumatic column, seat cushion at `z = -0.22`, armrests, backrest)
   * 3. Office Laptop (aluminum deck, keys, trackpad, hinge, open display facing `-Z` toward the bot)
   * 4. Coffee Glass (cork coaster, frosted glass, espresso, crema foam, sleeve band, handle)
   *
   * Aligned so the `Typing` clip lands hips on the chair (`z = -0.20, y = 0.48`) and hands over
   * the laptop keyboard (`z = +0.36`), while `Idle`/`Walk`/`Talk` stand smoothly at `(0, 0, 0)`.
   */
  function desk(roomKey: string, index: number, spot: Spot, w = 1.5, _top: number = C.wood) {
    void _top;
    const g = new THREE.Group();
    g.position.set(spot.x, 0, spot.z);
    g.rotation.y = spot.face;
    root.add(g);
    const assignedAgent = agents.find((agent) => agent.room === roomKey && agent.deskIndex === index);
    if (assignedAgent) agentDeskGroups.set(assignedAgent.id, g);

    const isExec = roomKey === "ceo";
    const deskZ = 0.55;
    const chairZ = -0.22;
    const laptopZ = 0.36;

    // 1. Office Desk
    if (isExec) {
      box(g, w, 0.08, 0.76, 0x7c4a2a, 0, 0.75, deskZ);
      box(g, w - 0.1, 0.72, 0.08, 0x5b341c, 0, 0.36, deskZ + 0.34);
      box(g, 0.1, 0.72, 0.72, 0x5b341c, -(w / 2 - 0.1), 0.36, deskZ);
      box(g, 0.1, 0.72, 0.72, 0x5b341c, w / 2 - 0.1, 0.36, deskZ);
    } else {
      box(g, w, 0.07, 0.76, 0xd6b48a, 0, 0.755, deskZ);
      box(g, w - 0.06, 0.04, 0.7, 0x334155, 0, 0.7, deskZ, false);
      box(g, w - 0.14, 0.42, 0.04, 0x475569, 0, 0.5, deskZ + 0.33, false);
      box(g, 0.06, 0.72, 0.06, 0x475569, -(w / 2 - 0.06), 0.36, deskZ - 0.33);
      box(g, 0.06, 0.72, 0.06, 0x475569, w / 2 - 0.06, 0.36, deskZ - 0.33);
      box(g, 0.06, 0.72, 0.06, 0x475569, -(w / 2 - 0.06), 0.36, deskZ + 0.33);
      box(g, 0.06, 0.72, 0.06, 0x475569, w / 2 - 0.06, 0.36, deskZ + 0.33);
      box(g, 0.34, 0.58, 0.62, 0x475569, -(w / 2 - 0.24), 0.4, deskZ);
      box(g, 0.28, 0.22, 0.02, 0x64748b, -(w / 2 - 0.24), 0.53, deskZ - 0.32, false);
      box(g, 0.28, 0.22, 0.02, 0x64748b, -(w / 2 - 0.24), 0.27, deskZ - 0.32, false);
    }

    // 2. Office Chair
    const seatColor = isExec ? 0x111827 : 0x1e293b;
    const frameColor = isExec ? 0x374151 : 0x475569;
    box(g, 0.46, 0.04, 0.07, 0x0f172a, 0, 0.05, chairZ, false);
    box(g, 0.07, 0.04, 0.46, 0x0f172a, 0, 0.05, chairZ, false);
    box(g, 0.06, 0.05, 0.06, 0x020617, -0.21, 0.025, chairZ, false);
    box(g, 0.06, 0.05, 0.06, 0x020617, 0.21, 0.025, chairZ, false);
    box(g, 0.06, 0.05, 0.06, 0x020617, 0, 0.025, chairZ + 0.21, false);
    box(g, 0.06, 0.05, 0.06, 0x020617, 0, 0.025, chairZ - 0.21, false);
    box(g, 0.08, 0.36, 0.08, frameColor, 0, 0.24, chairZ, false);
    box(g, 0.48, 0.07, 0.4, seatColor, 0, 0.435, chairZ);
    box(g, 0.05, 0.17, 0.05, frameColor, -0.26, 0.52, chairZ, false);
    box(g, 0.05, 0.17, 0.05, frameColor, 0.26, 0.52, chairZ, false);
    box(g, 0.07, 0.035, 0.24, 0x0f172a, -0.26, 0.61, chairZ + 0.02, false);
    box(g, 0.07, 0.035, 0.24, 0x0f172a, 0.26, 0.61, chairZ + 0.02, false);
    box(g, 0.08, 0.38, 0.05, frameColor, 0, 0.62, chairZ - 0.21, false);
    box(g, 0.44, 0.42, 0.07, seatColor, 0, 0.78, chairZ - 0.19);

    // 3. Office Laptop
    box(g, 0.46, 0.025, 0.3, 0xcbd5e1, 0, 0.802, laptopZ, false);
    box(g, 0.38, 0.012, 0.15, 0x1e293b, 0, 0.816, laptopZ + 0.03, false);
    box(g, 0.13, 0.011, 0.07, 0x94a3b8, 0, 0.816, laptopZ - 0.09, false);
    box(g, 0.32, 0.025, 0.025, 0x334155, 0, 0.82, laptopZ + 0.145, false);
    box(g, 0.46, 0.29, 0.022, 0x1e293b, 0, 0.96, laptopZ + 0.15);
    const screenTex = laptopScreenTexture(isExec ? "#a78bfa" : "#38bdf8");
    const screenMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      map: screenTex,
      emissive: 0xffffff,
      emissiveMap: screenTex,
      emissiveIntensity: 0.04,
      roughness: 0.35,
    });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.24), screenMat);
    screen.position.set(0, 0.96, laptopZ + 0.138);
    screen.rotation.y = Math.PI;
    g.add(screen);

    // 4. Coffee Glass
    const gx = w >= 1.8 ? 0.48 : 0.44;
    const gz = laptopZ;
    box(g, 0.16, 0.014, 0.16, 0xb45309, gx, 0.797, gz, false);
    box(g, 0.11, 0.15, 0.11, 0xbae6fd, gx, 0.88, gz, false);
    box(g, 0.095, 0.11, 0.095, 0x451a03, gx, 0.89, gz, false);
    box(g, 0.096, 0.02, 0.096, 0xfef3c7, gx, 0.955, gz, false);
    box(g, 0.12, 0.055, 0.12, 0xd97706, gx, 0.88, gz, false);
    box(g, 0.035, 0.08, 0.025, 0xbae6fd, gx + 0.07, 0.88, gz, false);

    cyl(g, 0.44, 0.44, 0.02, C.mintSoft, 0, 0.022, 0, false, 36);
    screens.set(`${roomKey}:${index}`, screenMat);
  }

  /** Draws every saved workstation in a room, so adding or removing a slot adds or removes a desk. */
  function roomDesks(roomKey: string, w: number, top: number = C.wood) {
    (roomSeats.get(roomKey) ?? []).forEach((spot, index) => desk(roomKey, index, spot, w, top));
  }

  function textPlane(text: string, w: number, h: number, bg: string, fg: string) {
    const canvas = document.createElement("canvas");
    canvas.width = 768;
    canvas.height = Math.round((768 * h) / w);
    const g = canvas.getContext("2d");
    if (g) {
      g.fillStyle = bg;
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.fillStyle = fg;
      g.font = `800 ${Math.round(canvas.height * 0.52)}px "Bricolage Grotesque Variable", system-ui, sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, canvas.width / 2, canvas.height * 0.54);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
  }

  return { M, leafMat, glow, paint, pickMat, box, cyl, blob, plant, tree, planter, roundTable, sofa, laptopScreenTexture, desk, roomDesks, textPlane, screens };
}
