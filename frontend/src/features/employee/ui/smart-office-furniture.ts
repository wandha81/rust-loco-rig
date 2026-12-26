import * as THREE from "three";
import { CSS3DObject } from "three/examples/jsm/renderers/CSS3DRenderer.js";
import type { SmartDisplayContent, SmartRoomItem } from "@/features/employee";
import { DEFAULT_DISPLAY_CONTENT } from "@/features/employee/domain/workstation-preferences";
import { renderMermaidSvg } from "@/features/visual-guide/ui/mermaid-client";
import { addBox, addPlant, createLabel } from "./smart-office-helpers";
import { restrictedDocument, sanitizeHtmlFragment, setDisplayDocument } from "./smart-office-sanitize";

/**
 * Furniture construction for the smart office scene: content displays
 * and the per-item furniture builders. Extracted verbatim (slice 4af).
 */
export function addDisplay(
  group: THREE.Group,
  materials: Map<number, THREE.MeshStandardMaterial>,
  title: string,
  dimensions: { width: number; height: number; x: number; y: number; z: number; cssWidth: number; cssHeight: number },
  content: SmartDisplayContent,
  frames: HTMLIFrameElement[],
) {
  addBox(group, materials, dimensions.width, dimensions.height, 0.11, 0x1c282d, 0, dimensions.y, dimensions.z);
  const screen = document.createElement("iframe");
  screen.title = `${title} room display`;
  screen.setAttribute("sandbox", "");
  screen.setAttribute("referrerpolicy", "no-referrer");
  screen.setAttribute("aria-hidden", "true");
  screen.tabIndex = -1;
  screen.style.cssText = `display:block;width:${dimensions.cssWidth}px;height:${dimensions.cssHeight}px;border:0;overflow:hidden;background:#102c29;pointer-events:none`;
  const object = new CSS3DObject(screen);
  object.position.set(dimensions.x, dimensions.y, dimensions.z + 0.061);
  object.scale.set(dimensions.width / dimensions.cssWidth, (dimensions.height - 0.04) / dimensions.cssHeight, 1);
  group.add(object);
  frames.push(screen);
  void setDisplayDocument(screen, content);
}

export function createFurniture(
  item: SmartRoomItem,
  materials: Map<number, THREE.MeshStandardMaterial>,
  rugColor: number,
  frames: HTMLIFrameElement[],
): THREE.Group {
  const group = new THREE.Group();
  group.name = `room-item:${item.id}`;
  const oak = 0x845f49;
  switch (item.type) {
    case "desk":
      addBox(group, materials, 3.25, 0.13, 1.15, oak, 0, 0.96, 0);
      for (const x of [-1.43, 1.43]) for (const z of [-0.43, 0.43]) addBox(group, materials, 0.12, 0.92, 0.12, 0x5a4639, x, 0.46, z);
      break;
    case "monitor":
      addBox(group, materials, 0.11, 0.38, 0.11, 0x43515a, 0, 1.05, 0.12);
      addBox(group, materials, 0.58, 0.07, 0.27, 0x34434a, 0, 1.055, 0.18);
      addDisplay(group, materials, "Monitor", { width: 1.85, height: 0.92, x: 0, y: 1.56, z: 0, cssWidth: 900, cssHeight: 420 }, item.displayContent ?? DEFAULT_DISPLAY_CONTENT, frames);
      break;
    case "tv":
      addBox(group, materials, 0.16, 0.56, 0.16, 0x35434a, 0, 0.54, 0);
      addBox(group, materials, 0.78, 0.08, 0.42, 0x34434a, 0, 0.12, 0);
      addDisplay(group, materials, "Large TV", { width: 2.45, height: 1.42, x: 0, y: 1.68, z: 0, cssWidth: 980, cssHeight: 568 }, item.displayContent ?? DEFAULT_DISPLAY_CONTENT, frames);
      break;
    case "chair":
      addBox(group, materials, 0.9, 0.14, 0.82, 0x394b50, 0, 0.63, 0);
      addBox(group, materials, 0.82, 0.92, 0.14, 0x46595e, 0, 1.12, 0.38);
      addBox(group, materials, 0.13, 0.62, 0.13, 0x394b50, 0, 0.31, 0);
      addBox(group, materials, 0.75, 0.08, 0.75, 0x394b50, 0, 0.07, 0);
      break;
    case "rug":
      addBox(group, materials, 3.8, 0.025, 2.05, rugColor, 0, 0.015, 0);
      break;
    case "plant":
      addPlant(group, materials);
      break;
    case "shelf":
      addBox(group, materials, 1.35, 0.12, 0.34, oak, 0, 0.08, 0);
      addBox(group, materials, 1.35, 0.12, 0.34, oak, 0, 0.62, 0);
      addBox(group, materials, 1.35, 0.12, 0.34, oak, 0, 1.16, 0);
      addBox(group, materials, 1.35, 0.12, 0.34, oak, 0, 1.7, 0);
      addBox(group, materials, 0.1, 1.8, 0.34, oak, -0.62, 0.9, 0);
      addBox(group, materials, 0.1, 1.8, 0.34, oak, 0.62, 0.9, 0);
      break;
    case "desktop":
      addBox(group, materials, 0.48, 0.8, 0.55, 0x39474b, 0, 0.42, 0);
      addBox(group, materials, 0.31, 0.11, 0.04, 0x43b99b, 0, 0.63, 0.305);
      addBox(group, materials, 0.025, 0.11, 0.025, 0x65e3b5, -0.12, 0.6, 0.305);
      break;
    case "speaker":
      addBox(group, materials, 0.18, 0.32, 0.2, 0x303a42, 0, 1.12, 0);
      addBox(group, materials, 0.06, 0.06, 0.025, 0xbdd2cb, 0, 1.14, 0.105);
      break;
    case "keyboard":
      addBox(group, materials, 0.78, 0.075, 0.28, 0xe8e7de, 0, 1.0, 0);
      addBox(group, materials, 0.68, 0.012, 0.018, 0x58615e, 0, 1.041, 0);
      break;
    case "mouse":
      addBox(group, materials, 0.12, 0.06, 0.19, 0x3b454b, 0, 1.0, 0);
      break;
    case "lamp":
      addBox(group, materials, 0.42, 0.08, 0.42, 0x58483d, 0, 0.04, 0);
      addBox(group, materials, 0.07, 1.3, 0.07, 0xb8a17d, 0, 0.73, 0);
      addBox(group, materials, 0.48, 0.28, 0.48, 0xf2d991, 0, 1.48, 0);
      break;
    case "book":
      addBox(group, materials, 0.28, 0.08, 0.2, 0x567e72, 0, 0.04, 0);
      addBox(group, materials, 0.26, 0.07, 0.19, 0xc27d53, 0.01, 0.115, 0);
      break;
    case "vase":
      addBox(group, materials, 0.2, 0.22, 0.2, 0x9bd8bc, 0, 0.11, 0);
      addBox(group, materials, 0.12, 0.1, 0.12, 0x82ba9e, 0, 0.27, 0);
      break;
  }
  group.position.set(item.x, item.y, item.z);
  group.rotation.set(item.rotationX * Math.PI / 180, item.rotationY * Math.PI / 180, item.rotationZ * Math.PI / 180);
  group.traverse((object) => {
    if (object instanceof THREE.Mesh) object.userData.smartRoomItemId = item.id;
  });
  return group;
}
