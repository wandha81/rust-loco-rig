import * as THREE from "three";
import { CEO_TABLE, DINING_TABLES, SCRUM_CENTER, SMOKE_BIN } from "@/features/workspace";
import type { createBuildingHelpers } from "./scene-building";
import { C } from "./scene-palette";
import type { OfficeOptions } from "./scene-types";

interface FurnitureDeps {
  root: THREE.Group;
  opts: OfficeOptions;
  agentDeskGroups: Map<number, THREE.Group>;
  helpers: ReturnType<typeof createBuildingHelpers>;
}

/**
 * Builds the static built-in furniture: reception/concierge and security
 * desks, CEO office, meeting + dining tables, kitchen, library, games room,
 * WC, corridor dressing, and perimeter planting. Extracted verbatim from
 * scene.ts createOffice (slice 4u stage 3).
 */
export function buildOfficeFurniture(deps: FurnitureDeps) {
  const { root, opts, agentDeskGroups, helpers } = deps;
  const { box, cyl, glow, roundTable, roomDesks, textPlane } = helpers;

  /* ---------- furniture ---------- */

  // CEO office
  cyl(root, 2.0, 2.0, 0.016, 0xdcc9a8, CEO_TABLE[0], 0.03, CEO_TABLE[1], false, 48);
  roomDesks("ceo", 1.9, C.woodDark);
  box(root, 0.42, 1.5, 3.4, C.woodDark, -19.6, 0.75, -9.4);
  [C.mint, C.gold, C.lake, C.clay, C.white].forEach((color, i) =>
    box(root, 0.06, 0.34, 0.5, color, -19.37, 0.5 + (i % 3) * 0.42, -10.6 + i * 0.6, false),
  );
  // C-level offices
  roomDesks("csuite", 1.6);
  box(root, 2.2, 0.8, 0.42, C.white, -9.4, 0.4, -5.5);

  // Management offices
  roomDesks("mgmt", 1.5);
  box(root, 0.42, 0.9, 2.2, C.white, 9.6, 0.45, -7.2);

  // Scrum room
  cyl(root, 1.5, 1.5, 0.016, C.mintSoft, SCRUM_CENTER[0], 0.03, SCRUM_CENTER[1], false, 48);
  box(root, 4.8, 1.6, 0.08, C.ink, 15, 1.4, -12.82);
  box(root, 4.6, 1.4, 0.04, C.white, 15, 1.4, -12.77, false);
  box(root, 0.08, 0.6, 0.08, C.ink, 13, 0.3, -12.82, false);
  box(root, 0.08, 0.6, 0.08, C.ink, 17, 0.3, -12.82, false);
  const notes = [C.sun, C.mint, C.lake, C.clay, C.mint, C.sun, C.lake, C.mint, C.mint];
  notes.forEach((color, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    box(root, 0.36, 0.28, 0.02, color, 13.6 + col * 1.4 + (row % 2) * 0.2, 1.82 - row * 0.4, -12.74, false);
  });
  // The Scrum room starts with no workstations; any added on /floorplan appear here.
  roomDesks("scrum", 1.5);

  // Employee offices
  roomDesks("employees", 1.5);
  box(root, 0.5, 0.95, 1.7, C.white, -19.5, 0.475, 3.6);

  // Receptionist workstation follows the concierge's saved desk marker.
  const concierge = opts.agents.find((agent) => agent.tier === "concierge");
  const receptionDesk = new THREE.Group();
  receptionDesk.position.set(4.3, 0, 3.6);
  root.add(receptionDesk);
  if (concierge) agentDeskGroups.set(concierge.id, receptionDesk);
  box(receptionDesk, 2.8, 1.0, 0.7, C.white, 0, 0.5, 1.0);
  box(receptionDesk, 3.0, 0.06, 0.86, C.wood, 0, 1.03, 1.0);
  box(receptionDesk, 2.82, 0.16, 0.04, C.mint, 0, 0.62, 1.37, false);
  cyl(root, 0.44, 0.44, 0.02, C.mintSoft, 4.3, 0.022, 3.6, false, 36);
  box(root, 2.5, 1.9, 0.14, C.ink, 4.5, 0.95, -1.74);
  const lobbySign = textPlane("RIMORA", 2.3, 0.7, "#16332a", "#82ddb8");
  lobbySign.position.set(4.5, 1.3, -1.66);
  root.add(lobbySign);
  box(root, 2.2, 0.016, 1.2, C.ink, 2, 0.03, 8.1, false);
  box(root, 0.22, 2.4, 0.22, C.white, 0.72, 1.2, 9);
  box(root, 0.22, 2.4, 0.22, C.white, 3.28, 1.2, 9);
  box(root, 2.9, 0.18, 0.3, C.mint, 2, 2.47, 9);

  // Security workstation, positioned beside the public entrance.
  const security = opts.agents.find((agent) => agent.tier === "security");
  const securityDesk = new THREE.Group();
  securityDesk.position.set(3.9, 0, 10.7);
  root.add(securityDesk);
  if (security) agentDeskGroups.set(security.id, securityDesk);
  box(securityDesk, 0.7, 1.05, 0.5, C.navy, 1.1, 0.525, 0);
  box(securityDesk, 0.82, 0.05, 0.62, C.white, 1.1, 1.07, 0, false);

  // Street sign

  box(root, 3.2, 1.0, 0.3, C.ink, -3.4, 0.3, 11.4);
  const streetSign = textPlane("RIMORA", 3.0, 0.8, "#16332a", "#ffffff");
  streetSign.position.set(-3.4, 0.34, 11.56);
  root.add(streetSign);

  // Cafeteria
  for (const [x, z] of DINING_TABLES.cafeteria) {
    roundTable(root, x, z, 0.6);
    cyl(root, 0.06, 0.05, 0.1, C.mint, x + 0.2, 0.82, z + 0.12, false, 12);
    cyl(root, 0.06, 0.05, 0.1, C.white, x - 0.18, 0.82, z - 0.2, false, 12);
  }
  box(root, 1.3, 0.95, 2.2, C.white, 12.15, 0.475, 7.6);
  box(root, 1.4, 0.05, 2.3, C.wood, 12.15, 0.975, 7.6, false);
  box(root, 0.5, 0.55, 0.5, C.dark, 12.3, 1.27, 8.2);
  cyl(root, 0.07, 0.06, 0.12, C.mint, 12.1, 1.06, 7.2, false, 12);
  cyl(root, 0.07, 0.06, 0.12, C.white, 12.3, 1.06, 7.0, false, 12);
  box(root, 0.9, 1.8, 0.7, C.ink, 6.75, 0.9, 8.3);
  const cooler = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 1.3), glow(0x9fe8cc, 0.7));
  cooler.position.set(6.75, 1.0, 7.94);
  cooler.rotation.y = Math.PI;
  root.add(cooler);
  // Restaurant
  for (const [x, z] of DINING_TABLES.restaurant) {
    box(root, 1.0, 0.05, 1.0, 0xfffaf2, x, 0.74, z);
    box(root, 1.04, 0.2, 1.04, 0xf7ecdd, x, 0.63, z, false);
    cyl(root, 0.07, 0.07, 0.56, C.woodDark, x, 0.28, z, false, 10);
    cyl(root, 0.045, 0.045, 0.13, glow(0xffc46b, 1.2), x, 0.84, z, false, 10);
  }
  box(root, 5.4, 1.0, 0.8, C.ink, 16.5, 0.5, 8.3);
  box(root, 5.5, 0.05, 0.9, C.woodDark, 16.5, 1.03, 8.3, false);
  cyl(root, 0.2, 0.2, 0.22, 0xcfd9d4, 15.2, 1.17, 8.3, true, 16);
  cyl(root, 0.26, 0.26, 0.16, 0xcfd9d4, 17.6, 1.14, 8.3, true, 16);
  // Smoking patio
  for (const [x, z] of [[7.3, 9.8], [14.7, 9.8], [7.3, 14.3], [14.7, 14.3]]) {
    box(root, 0.14, 2.3, 0.14, C.woodDark, x, 1.15, z);
  }
  box(root, 7.6, 0.1, 0.14, C.woodDark, 11, 2.3, 9.8);
  box(root, 7.6, 0.1, 0.14, C.woodDark, 11, 2.3, 14.3);
  for (let i = 0; i < 7; i++) box(root, 0.08, 0.06, 4.8, C.wood, 7.9 + i * 1.03, 2.38, 12.05);
  box(root, 3.2, 0.1, 0.5, C.wood, 11.9, 0.42, 14.3);
  box(root, 3.2, 0.4, 0.08, C.wood, 11.9, 0.72, 14.52);
  box(root, 0.1, 0.42, 0.44, C.woodDark, 10.5, 0.21, 14.3, false);
  box(root, 0.1, 0.42, 0.44, C.woodDark, 13.3, 0.21, 14.3, false);
  cyl(root, 0.2, 0.17, 0.7, 0x55635c, SMOKE_BIN[0], 0.35, SMOKE_BIN[1], true, 16);
  cyl(root, 0.19, 0.19, 0.03, 0xd8d2c4, SMOKE_BIN[0], 0.71, SMOKE_BIN[1], false, 16);
  // Enclosed site perimeter: low metal fencing, a pedestrian gate, and a wide vehicle gate.
  const fenceColor = 0x536f61;
  const fenceY = 0.82;
  const post = (x: number, z: number, h = 1.55) => box(root, 0.13, h, 0.13, fenceColor, x, h / 2, z);
  const fenceX = (x0: number, x1: number, z: number) => {
    if (x1 <= x0) return;
    for (let x = x0; x <= x1 + 0.01; x += 2.4) post(x, z);
    box(root, x1 - x0, 0.07, 0.07, fenceColor, (x0 + x1) / 2, fenceY, z, false);
    box(root, x1 - x0, 0.07, 0.07, fenceColor, (x0 + x1) / 2, 0.34, z, false);
  };
  const fenceZ = (z0: number, z1: number, x: number) => {
    if (z1 <= z0) return;
    for (let z = z0; z <= z1 + 0.01; z += 2.4) post(x, z);
    box(root, 0.07, 0.07, z1 - z0, fenceColor, x, fenceY, (z0 + z1) / 2, false);
    box(root, 0.07, 0.07, z1 - z0, fenceColor, x, 0.34, (z0 + z1) / 2, false);
  };
  const site = { left: -29, right: 29, top: -22, bottom: 21 };
  fenceX(site.left, site.right, site.top);
  fenceZ(site.top, site.bottom, site.left);
  fenceZ(site.top, site.bottom, site.right);
  fenceX(site.left, -4.2, site.bottom);
  fenceX(4.2, site.right, site.bottom);
  // Vehicle gate opening (the front driveway also reads clearly in the plan).
  post(-4.2, site.bottom, 2.05); post(4.2, site.bottom, 2.05);
  box(root, 0.11, 1.25, 3.85, 0x81998b, -2.2, 0.7, site.bottom, false);
  box(root, 0.11, 1.25, 3.85, 0x81998b, 2.2, 0.7, site.bottom, false);
  for (const z of [-13, -9, -5, -1, 3, 7]) {
    const x0 = 21.3;
    const x1 = 28.2;
    const center = (x0 + x1) / 2;
    box(root, x1 - x0, 0.035, 2.55, 0x8c9690, center, 0.012, z, false);
    for (const x of [x0, x0 + 1.75, x0 + 3.5, x0 + 5.25, x1]) {
      box(root, 0.08, 0.045, 2.4, 0xf3f1df, x, 0.04, z, false);
    }
    box(root, 0.28, 0.08, 0.08, 0xd8b45a, x0 + 0.22, 0.08, z - 1.27, false);
    box(root, 0.28, 0.08, 0.08, 0xd8b45a, x1 - 0.22, 0.08, z - 1.27, false);
  }
  box(root, 6.2, 0.035, 3.2, 0x9b9481, 0, 0.012, 19, false);
  box(root, 4.7, 0.045, 0.12, fenceColor, 0, 0.72, 17.5, false);
  const entranceSign = textPlane("RIMORA AI · OFFICE GROUNDS", 8.5, 0.9, "#f4f1e7", "#29453a");
  entranceSign.position.set(0, 2.05, 20.35);
  entranceSign.rotation.x = -0.2;
  root.add(entranceSign);
}
