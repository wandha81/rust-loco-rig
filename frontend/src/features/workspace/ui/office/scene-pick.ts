import * as THREE from "three";
import { isOfficeObjectHref, OFFICE_OBJECT_HREF_LABELS, type OfficeObjectHref } from "@/features/workspace";

/** Screen-space picking for the office scene: invisible dashboard-screen click targets. */
/** What a pointer is over (or just clicked) in the scene. */
export type ScenePick =
  | { kind: "agent"; id: number }
  | { kind: "screen"; href: OfficeObjectHref; mesh: THREE.Object3D };

/** Size of the invisible click target laid over a dashboard screen, in metres. */
const SCREEN_HIT = { width: 3.0, height: 1.75, y: 2.0, z: 0.2 };

/**
 * Builds the invisible click target that sits just in front of a dashboard screen. The screen's
 * own animated bars are decorative, so picking uses this plane instead, the same way a bot is
 * picked from its invisible cylinder rather than from its body.
 */
export function createScreenHitMesh(href: OfficeObjectHref, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_HIT.width, SCREEN_HIT.height), material);
  mesh.position.set(0, SCREEN_HIT.y, SCREEN_HIT.z);
  mesh.userData.screenHref = href;
  return mesh;
}

/**
 * Resolves a pointer pick from pre-computed raycast results. Agents are tested before screens, so
 * a bot standing in front of a dashboard always wins the click.
 */
export function resolvePick(
  agentHits: THREE.Intersection[],
  screenHits: THREE.Intersection[],
  isAgentVisible: (id: number) => boolean,
): ScenePick | null {
  for (const hit of agentHits) {
    const id = hit.object.userData.agentId as number | undefined;
    if (typeof id === "number" && isAgentVisible(id)) return { kind: "agent", id };
  }
  for (const hit of screenHits) {
    const href = hit.object.userData.screenHref as string | undefined;
    if (isOfficeObjectHref(href)) return { kind: "screen", href, mesh: hit.object };
  }
  return null;
}

/** Label shown over a dashboard screen while the pointer is on it. */
export const screenHintLabel = (href: OfficeObjectHref) => `Open ${OFFICE_OBJECT_HREF_LABELS[href]}`;
