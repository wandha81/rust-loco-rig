import * as THREE from "three";
import { makeCanvas, makeTexture } from "./mod-workspace-canvas";
import type { WorkspacePalette } from "./mod-workspace-types";

/**
 * Static table dressing for the MOD workspace scene: floor, table,
 * grid, energy rings, core, and particles. Extracted verbatim (slice 4ae).
 */
export function buildStaticScene(scene: THREE.Scene, palette: WorkspacePalette) {
  const floor = new THREE.Mesh(new THREE.CircleGeometry(12, 96), new THREE.MeshStandardMaterial({ color: palette.floor, metalness: palette.light ? 0.18 : 0.62, roughness: palette.light ? 0.68 : 0.42 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.34;
  floor.receiveShadow = true;
  scene.add(floor);
  const tableBase = new THREE.Mesh(new THREE.CylinderGeometry(7.05, 7.25, 0.42, 96), new THREE.MeshStandardMaterial({ color: palette.tableBase, metalness: palette.light ? 0.24 : 0.94, roughness: palette.light ? 0.45 : 0.24, emissive: palette.light ? "#ffffff" : palette.accent, emissiveIntensity: palette.light ? 0.03 : 0.09 }));
  tableBase.position.y = -0.06;
  tableBase.castShadow = true;
  tableBase.receiveShadow = true;
  scene.add(tableBase);
  const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(6.95, 7.05, 0.075, 96), new THREE.MeshPhysicalMaterial({ color: palette.tableTop, metalness: palette.light ? 0.18 : 0.52, roughness: palette.light ? 0.42 : 0.12, transparent: true, opacity: palette.light ? 0.96 : 0.88, clearcoat: 1, clearcoatRoughness: 0.09 }));
  tableTop.position.y = 0.18;
  tableTop.receiveShadow = true;
  scene.add(tableTop);
  const gridCanvas = makeCanvas(1024, 1024);
  const gridCtx = gridCanvas.getContext("2d");
  if (gridCtx) {
    gridCtx.fillStyle = palette.tableTop; gridCtx.fillRect(0, 0, 1024, 1024);
    gridCtx.strokeStyle = palette.grid; gridCtx.lineWidth = 2;
    for (let x = 0; x <= 1024; x += 64) { gridCtx.beginPath(); gridCtx.moveTo(x, 0); gridCtx.lineTo(x, 1024); gridCtx.stroke(); }
    for (let y = 0; y <= 1024; y += 64) { gridCtx.beginPath(); gridCtx.moveTo(0, y); gridCtx.lineTo(1024, y); gridCtx.stroke(); }
    gridCtx.strokeStyle = palette.accentSecondary; gridCtx.globalAlpha = 0.38; gridCtx.lineWidth = 2;
    gridCtx.beginPath(); gridCtx.arc(512, 512, 450, 0, Math.PI * 2); gridCtx.stroke();
  }
  const gridTexture = makeTexture(gridCanvas);
  const tableGrid = new THREE.Mesh(new THREE.PlaneGeometry(13.8, 13.8), new THREE.MeshBasicMaterial({ map: gridTexture, transparent: true, opacity: palette.light ? 0.28 : 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
  tableGrid.rotation.x = -Math.PI / 2;
  tableGrid.position.y = 0.223;
  scene.add(tableGrid);
  const energyRings = new THREE.Group();
  energyRings.position.y = 0.24;
  scene.add(energyRings);
  [6.25, 5.15, 3.9, 2.6].forEach((radius, index) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, index === 0 ? 0.035 : 0.012, 8, 120), new THREE.MeshBasicMaterial({ color: index === 2 ? palette.accentSecondary : palette.accent, transparent: true, opacity: palette.light ? (index === 0 ? 0.4 : 0.2) : (index === 0 ? 0.58 : 0.34), toneMapped: false }));
    ring.rotation.x = Math.PI / 2;
    energyRings.add(ring);
  });
  const core = new THREE.Group();
  core.position.set(0, 1.1, 0.2);
  scene.add(core);
  const coreOuter = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 1), new THREE.MeshBasicMaterial({ color: palette.accentSecondary, wireframe: true, transparent: true, opacity: 0.78, toneMapped: false }));
  const coreInner = new THREE.Mesh(new THREE.OctahedronGeometry(0.31, 0), new THREE.MeshBasicMaterial({ color: palette.accent, transparent: true, opacity: 0.52, toneMapped: false }));
  core.add(coreOuter, coreInner);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.36, 1.6, 24, 1, true), new THREE.MeshBasicMaterial({ color: palette.accent, transparent: true, opacity: 0.075, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  beam.position.y = -0.92;
  core.add(beam);
  core.add(new THREE.PointLight(palette.accentSecondary, 2.2, 5));

  const particles = new Float32Array(360 * 3);
  for (let index = 0; index < 360; index++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.sqrt(Math.random()) * 6.6;
    particles[index * 3] = Math.cos(angle) * radius;
    particles[index * 3 + 1] = 0.35 + Math.random() * 4.2;
    particles[index * 3 + 2] = Math.sin(angle) * radius;
  }
  const particleGeometry = new THREE.BufferGeometry();
  particleGeometry.setAttribute("position", new THREE.BufferAttribute(particles, 3));
  const particleMaterial = new THREE.PointsMaterial({ color: palette.accent, size: 0.035, transparent: true, opacity: palette.light ? 0.24 : 0.68, sizeAttenuation: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const particleField = new THREE.Points(particleGeometry, particleMaterial);
  scene.add(particleField);

  return { floor, tableBase, tableTop, gridCtx, gridTexture, tableGrid, energyRings, core, coreOuter, coreInner, beam, particleMaterial, particleField, particleGeometry };
}

export type ModWorkspaceStaticScene = ReturnType<typeof buildStaticScene>;
