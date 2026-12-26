import * as THREE from "three";
import { buildHumanAvatar } from "./avatar-mesh";
import type { TourAgentDTO } from "@/features/agents";
import { slotSeat, type OfficeLayoutConfig, type Pt, type Spot } from "@/features/workspace";
import type { createBuildingHelpers } from "./scene-building";
import type { OfficeOptions, OfficeWorkstationOptions } from "./scene-types";

interface WorkstationDeps {
  root: THREE.Group;
  layout: OfficeLayoutConfig;
  opts: OfficeOptions;
  walkCfg: NonNullable<OfficeWorkstationOptions["walk"]> | null;
  wrapSeat: (agent: TourAgentDTO) => Spot | null;
  helpers: ReturnType<typeof createBuildingHelpers>;
}

/**
 * Builds the employee-workstation mode state: the signed-in employee's seat
 * and avatar beside their assistant bot, plus the WASD walker state used by
 * walk mode. Extracted verbatim from scene.ts createOffice (slice 4v
 * stage 4); `walker` is a stable object mutated by the walk/camera passes.
 */
export function createWorkstation(deps: WorkstationDeps) {
  const { root, layout, opts, walkCfg, wrapSeat, helpers } = deps;
  const { box } = helpers;

  /* ---------- employee workstation mode ---------- */
  const workstation = opts.workstation ?? null;
  const workAgent = workstation ? opts.agents.find((agent) => agent.id === workstation.agentId) ?? null : null;
  const workSpot = workAgent ? (slotSeat(layout, workAgent.room, workAgent.deskIndex) ?? wrapSeat(workAgent)) : null;
  const employeeGuest = workSpot && workstation ? new THREE.Group() : null;
  let employeeGuestInner: THREE.Group | null = null;
  if (employeeGuest && workstation) {
    const inner = new THREE.Group();
    employeeGuestInner = inner;
    buildHumanAvatar(
      inner,
      {
        id: -1,
        gender: workstation.employee.gender,
        avatar: "reed",
        accent: workstation.employee.accent,
        shirtColor: workstation.employee.shirtColor,
        hairColor: workstation.employee.hairColor,
        isOwner: false,
        tier: "employee",
      },
      opts.dressCodeStyle,
      box,
    );
    employeeGuest.add(inner);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 0.5, 36),
      new THREE.MeshBasicMaterial({ color: 0x2bb583, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.045;
    employeeGuest.add(ring);
    employeeGuest.position.set(workSpot!.x, 0, workSpot!.z);
    employeeGuest.rotation.y = workSpot!.face;
    root.add(employeeGuest);
  }

  /* ---------- employee walk mode ---------- */
  const walker = walkCfg && workSpot && employeeGuest
    ? { pos: [workSpot.x, workSpot.z] as Pt, yaw: workSpot.face, drag: null as { x: number; y: number } | null, moving: false }
    : null;
  const firstNameOf = (full: string) => full.trim().split(/\s+/)[0] ?? full;

  return { workstation, workSpot, employeeGuest, employeeGuestInner, walker, firstNameOf };
}
