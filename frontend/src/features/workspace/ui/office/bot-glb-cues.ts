import * as THREE from "three";
import type { AgentRosterDTO } from "@/features/agents";

/**
 * Role-cue dressing for bot models (security/concierge/owner gear)
 * attached into cloned rigs. Extracted verbatim (slice 4ax).
 */
export function attachRoleCues(
  wrapper: THREE.Group,
  modelRoot: THREE.Object3D,
  agent: Pick<AgentRosterDTO, "isOwner" | "tier"> & { gender?: string },
  bounds: THREE.Box3,
  cueMaterials: THREE.Material[],
) {
  if (!agent.isOwner && agent.tier !== "security" && agent.tier !== "concierge") {
    return;
  }

  const headPivot = modelRoot.getObjectByName("HeadPivot");
  const hipsPivot = modelRoot.getObjectByName("Hips");
  const hasNamedRig = Boolean(headPivot && hipsPivot);
  const isFem = agent.gender === "feminine";

  const makeMat = (color: number, roughness = 0.72, metalness = 0.08) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
    cueMaterials.push(m);
    return m;
  };
  const addPart = (
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
  };

  if (agent.tier === "security") {
    const capMat = makeMat(0x26334d, 0.85, 0);
    const badgeMat = makeMat(0xe2c15a, 0.35, 0.45);
    if (hasNamedRig && headPivot && hipsPivot) {
      addPart(headPivot, isFem ? 0.56 : 0.58, 0.11, 0.52, capMat, 0, 0.59, -0.01);
      addPart(headPivot, isFem ? 0.56 : 0.58, 0.04, 0.2, capMat, 0, 0.545, 0.26);
      addPart(hipsPivot, 0.09, 0.1, 0.025, badgeMat, isFem ? 0.125 : 0.15, 0.41, isFem ? 0.15 : 0.168);
    } else {
      const h = Math.max(1, bounds.max.y - bounds.min.y);
      addPart(wrapper, 0.44, 0.095, 0.36, capMat, 0, bounds.max.y + 0.03, -0.01);
      addPart(wrapper, 0.45, 0.035, 0.18, capMat, 0, bounds.max.y - 0.01, 0.16);
      addPart(wrapper, 0.085, 0.095, 0.025, badgeMat, 0.14, h * 0.64, Math.max(0.14, bounds.max.z * 0.92));
    }
  }

  if (agent.tier === "concierge") {
    const bandMat = makeMat(0x64e3b6, 0.7, 0);
    if (hasNamedRig && headPivot) {
      addPart(headPivot, isFem ? 0.565 : 0.585, 0.065, isFem ? 0.48 : 0.49, bandMat, 0, 0.45, 0);
    } else {
      const h = Math.max(1, bounds.max.y - bounds.min.y);
      addPart(wrapper, 0.5, 0.055, 0.44, bandMat, 0, h * 0.86, 0);
    }
  }

  if (agent.isOwner) {
    const haloMat = makeMat(0xe4bb52, 0.32, 0.45);
    const haloY = hasNamedRig ? 0.7 : bounds.max.y + 0.11;
    const parent = hasNamedRig && headPivot ? headPivot : wrapper;
    for (const side of [-1, 1]) {
      addPart(parent, 0.42, 0.032, 0.032, haloMat, 0, haloY, side * 0.16);
      addPart(parent, 0.032, 0.032, 0.32, haloMat, side * 0.194, haloY, 0);
    }
  }
}
