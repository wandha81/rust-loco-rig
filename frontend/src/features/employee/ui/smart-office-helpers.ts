import * as THREE from "three";
import { FAIRIES } from "./smart-office-types";

/**
 * Small 3D building helpers for the smart office scene: labels,
 * boxes, plants, and fairy lights. Extracted verbatim (slice 4af).
 */
export function createLabel(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "rgba(18, 36, 32, 0.88)";
    context.beginPath();
    context.roundRect(10, 10, 492, 108, 28);
    context.fill();
    context.fillStyle = color;
    context.font = "bold 48px system-ui, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(text.slice(0, 24), 256, 65);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(1.2, 0.3, 1);
  return sprite;
}

export function addBox(
  parent: THREE.Object3D,
  materials: Map<number, THREE.MeshStandardMaterial>,
  width: number,
  height: number,
  depth: number,
  color: number,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  let material = materials.get(color);
  if (!material) {
    material = new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.04 });
    materials.set(color, material);
  }
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function addPlant(parent: THREE.Object3D, materials: Map<number, THREE.MeshStandardMaterial>) {
  addBox(parent, materials, 0.48, 0.38, 0.48, 0x997052, 0, 0.2, 0);
  addBox(parent, materials, 0.12, 0.84, 0.12, 0x4f9467, 0, 0.78, 0);
  addBox(parent, materials, 0.48, 0.13, 0.13, 0x5ca574, -0.17, 0.91, 0);
  addBox(parent, materials, 0.13, 0.14, 0.48, 0x72b982, 0.13, 0.66, 0);
  addBox(parent, materials, 0.44, 0.12, 0.12, 0x71ae70, 0.12, 1.11, 0);
}

export function makeFairy(
  parent: THREE.Object3D,
  materials: Map<number, THREE.MeshStandardMaterial>,
  index: number,
  name: string,
  bodyColor: number,
  wingColor: number,
): { root: THREE.Group; leftWing: THREE.Group; rightWing: THREE.Group; phase: number; baseY: number } {
  const root = new THREE.Group();
  parent.add(root);
  const body = new THREE.Group();
  root.add(body);
  addBox(body, materials, 0.26, 0.34, 0.22, bodyColor, 0, 0, 0);
  addBox(body, materials, 0.16, 0.22, 0.25, 0xf5d0aa, 0, 0.25, 0.01);
  addBox(body, materials, 0.2, 0.11, 0.27, bodyColor, 0, -0.19, 0);
  addBox(body, materials, 0.3, 0.24, 0.28, 0xf0c9a5, 0, 0.44, 0.02);
  addBox(body, materials, 0.33, 0.1, 0.32, bodyColor, 0, 0.57, -0.01);
  addBox(body, materials, 0.36, 0.08, 0.32, bodyColor, 0, 0.47, -0.07);
  for (const side of [-1, 1]) {
    addBox(body, materials, 0.045, 0.05, 0.025, 0x302b36, side * 0.075, 0.46, 0.16);
    addBox(body, materials, 0.1, 0.08, 0.12, bodyColor, side * 0.2, 0.04, 0);
    addBox(body, materials, 0.08, 0.18, 0.09, 0xf0c9a5, side * 0.2, -0.18, 0);
  }
  const wingMaterial = new THREE.MeshStandardMaterial({ color: wingColor, roughness: 0.3, metalness: 0.08, transparent: true, opacity: 0.82, emissive: wingColor, emissiveIntensity: 0.16 });
  const leftWing = new THREE.Group();
  const rightWing = new THREE.Group();
  leftWing.position.set(-0.12, 0.16, -0.12);
  rightWing.position.set(0.12, 0.16, -0.12);
  body.add(leftWing, rightWing);
  for (const wing of [leftWing, rightWing]) {
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.36, 0.055), wingMaterial);
    upper.position.set(0, 0.13, 0);
    upper.rotation.z = wing === leftWing ? -0.25 : 0.25;
    const lower = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.05), wingMaterial);
    lower.position.set(0, -0.13, 0.01);
    lower.rotation.z = wing === leftWing ? 0.18 : -0.18;
    wing.add(upper, lower);
  }
  const halo = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), new THREE.MeshBasicMaterial({ color: wingColor }));
  halo.position.set(0, 0.8, 0);
  root.add(halo);
  const label = createLabel(name, `#${new THREE.Color(bodyColor).getHexString()}`);
  label.position.set(0, 1.08, 0);
  root.add(label);
  return { root, leftWing, rightWing, phase: index * 2.1, baseY: 0 };
}
