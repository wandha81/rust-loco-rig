import * as THREE from "three";
import type { SimContext } from "@/features/workspace";
import type { buildOfficeRouter } from "@/features/workspace/ui/office/routing";
import type { Pt } from "@/features/workspace";
import type { createWorkstation } from "./scene-workstation";
import type { OfficeWorkstationOptions } from "./scene-types";

type Walker = ReturnType<typeof createWorkstation>["walker"];

interface WalkDeps {
  walker: Walker;
  walkCfg: NonNullable<OfficeWorkstationOptions["walk"]> | null;
  employeeGuest: THREE.Group | null;
  employeeGuestInner: THREE.Group | null;
  reduced: boolean;
  routeOffice: ReturnType<typeof buildOfficeRouter>;
}

/**
 * Employee walk-mode locomotion: WASD steering of the employee avatar around
 * the routed office, plus live-consultation waypoint offsets. Extracted
 * verbatim from scene.ts createOffice (slice 4v stage 4).
 */
export function createEmployeeWalk(deps: WalkDeps) {
  const { walker, walkCfg, employeeGuest, employeeGuestInner, reduced, routeOffice } = deps;

  /* ---------- employee walk mode ---------- */
  function updateWalker(dt: number, t: number) {
    if (!walker || !walkCfg || !employeeGuest || !employeeGuestInner) return;
    const input = walkCfg.inputRef.current;
    const turn = Number(input.turnRight) - Number(input.turnLeft);
    walker.yaw -= turn * dt * 1.7;
    const forward = Number(input.forward) - Number(input.backward);
    const strafe = Number(input.right) - Number(input.left);
    const magnitude = Math.hypot(forward, strafe);
    const prevX = walker.pos[0];
    const prevZ = walker.pos[1];
    if (magnitude > 0) {
      const f = forward / magnitude;
      const s = strafe / magnitude;
      const dx = Math.sin(walker.yaw) * f - Math.cos(walker.yaw) * s;
      const dz = Math.cos(walker.yaw) * f + Math.sin(walker.yaw) * s;
      // Keep the route target above the router's short-distance cutoff at normal frame rates.
      const distance = Math.max(0.1, Math.min(0.24, 2.4 * dt));
      const destination: Pt = [walker.pos[0] + dx * distance, walker.pos[1] + dz * distance];
      destination[0] = Math.max(-22, Math.min(22, destination[0]));
      destination[1] = Math.max(-16, Math.min(22, destination[1]));
      const path = routeOffice(walker.pos, destination);
      let remaining = 2.4 * dt;
      for (const point of path) {
        const leg = Math.hypot(point[0] - walker.pos[0], point[1] - walker.pos[1]);
        if (leg < 1e-5) continue;
        const step = Math.min(remaining, leg);
        walker.pos[0] += ((point[0] - walker.pos[0]) / leg) * step;
        walker.pos[1] += ((point[1] - walker.pos[1]) / leg) * step;
        remaining -= step;
        if (remaining <= 1e-5) break;
      }
    }
    walker.moving = magnitude > 0 && Math.hypot(walker.pos[0] - prevX, walker.pos[1] - prevZ) > 1e-4;
    const thirdPerson = input.view !== "first";
    employeeGuestInner.visible = thirdPerson;
    if (!reduced) {
      if (walker.moving) {
        employeeGuestInner.position.y = Math.abs(Math.sin(t * 9 + 0.5)) * 0.07;
        employeeGuestInner.rotation.z = Math.sin(t * 9 + 0.5) * 0.05;
      } else {
        employeeGuestInner.position.y = 0.012 + Math.sin(t * 2 + 0.5) * 0.012;
        employeeGuestInner.rotation.z = 0;
      }
    }
    employeeGuest.position.set(walker.pos[0], 0, walker.pos[1]);
    employeeGuest.rotation.y = walker.yaw;
  }

  const liveWalkTarget = (walk: NonNullable<SimContext["liveWalk"]>, agentId: number, index: number): Pt => {
    const point = walk.waypoints[index] ?? walk.waypoints[walk.waypoints.length - 1];
    if (!point) return [0, 0];
    const participantIndex = walk.participantIds.indexOf(agentId);
    const offset = (participantIndex - (walk.participantIds.length - 1) / 2) * 0.52;
    if (index === 0) return walk.gatherAxis === "x" ? [point[0] + offset, point[1]] : [point[0], point[1] + offset];
    return [point[0], point[1] + offset];
  };

  return { updateWalker, liveWalkTarget };
}
