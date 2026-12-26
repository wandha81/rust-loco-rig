import * as THREE from "three";
import { buildHumanAvatar } from "./avatar-mesh";
import { computeAnimTimeScale } from "./bot-glb";
import { EDITABLE_ROOMS, ROOMS, slotsFor, type OfficeLayoutConfig, type Pt } from "@/features/workspace";
import type { buildOfficeRouter } from "@/features/workspace/ui/office/routing";
import type { createBuildingHelpers } from "./scene-building";
import type { createOfficeBots } from "./scene-bots";
import type { LabelPlacer } from "./scene-labels";
import type { OfficeOptions, RemotePresence } from "./scene-types";

interface PresenceDeps {
  root: THREE.Group;
  labels: HTMLElement;
  layout: OfficeLayoutConfig;
  opts: OfficeOptions;
  reduced: boolean;
  routeOffice: ReturnType<typeof buildOfficeRouter>;
  helpers: ReturnType<typeof createBuildingHelpers>;
  firstNameOf: (full: string) => string;
  place: LabelPlacer;
  botSys: ReturnType<typeof createOfficeBots>;
}

/**
 * Remote co-presence and tour steering: other signed-in employees' avatars
 * (synced in, eased toward targets each frame) and the tour guest's WASD
 * locomotion with room-enter announcements. Extracted verbatim from
 * scene.ts createOffice (slice 4v stage 4); tour state lives on the bots
 * handle (botSys) and is read/written through it.
 */
export function createPresence(deps: PresenceDeps) {
  const { root, labels, layout, opts, reduced, routeOffice, helpers, firstNameOf, place, botSys } = deps;
  const { box } = helpers;
  const { tourGuest, tourGuestInner, tourPosition } = botSys;

  /* ---------- remote co-presence (other signed-in employees) ---------- */
  interface RemoteVisual {
    group: THREE.Group;
    inner: THREE.Group;
    label: HTMLSpanElement;
    key: number;
    target: { x: number; z: number; yaw: number; moving: boolean };
  }
  const remoteVisuals = new Map<number, RemoteVisual>();
  const presenceBotTargets = new Map<number, { x: number; z: number; yaw: number; label: string }>();

  function syncRemotePresences(list: RemotePresence[]) {
    const seen = new Set<number>();
    presenceBotTargets.clear();
    for (const p of list) {
      seen.add(p.key);
      if (p.botId) presenceBotTargets.set(p.botId, { x: p.botX, z: p.botZ, yaw: p.botYaw, label: firstNameOf(p.fullName) });
      const existing = remoteVisuals.get(p.key);
      if (existing) {
        existing.target = { x: p.x, z: p.z, yaw: p.yaw, moving: p.moving };
        continue;
      }
      const group = new THREE.Group();
      const inner = new THREE.Group();
      buildHumanAvatar(
        inner,
        { id: -p.key, gender: p.gender, avatar: "reed", accent: p.accent, shirtColor: p.shirtColor, hairColor: p.hairColor, isOwner: false, tier: "employee" },
        opts.dressCodeStyle,
        box,
      );
      group.add(inner);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.4, 0.5, 36),
        new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.9, depthWrite: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.045;
      group.add(ring);
      group.position.set(p.x, 0, p.z);
      group.rotation.y = p.yaw;
      root.add(group);
      const label = document.createElement("span");
      label.className = "office-tag office-tag--remote";
      label.setAttribute("aria-hidden", "true");
      const nameEl = document.createElement("strong");
      nameEl.textContent = p.fullName;
      const deptEl = document.createElement("span");
      deptEl.textContent = p.department || "Employee";
      label.append(nameEl, deptEl);
      labels.appendChild(label);
      remoteVisuals.set(p.key, { group, inner, label, key: p.key, target: { x: p.x, z: p.z, yaw: p.yaw, moving: p.moving } });
    }
    for (const [key, visual] of [...remoteVisuals]) {
      if (seen.has(key)) continue;
      root.remove(visual.group);
      visual.label.remove();
      visual.group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        const material = mesh.material as THREE.Material | THREE.Material[];
        for (const m of Array.isArray(material) ? material : [material]) m.dispose();
      });
      remoteVisuals.delete(key);
    }
  }

  function updateRemotePresences(dt: number, t: number) {
    for (const visual of remoteVisuals.values()) {
      const k = 1 - Math.exp(-dt * 6);
      const g = visual.group;
      g.position.x += (visual.target.x - g.position.x) * k;
      g.position.z += (visual.target.z - g.position.z) * k;
      const dyaw = Math.atan2(Math.sin(visual.target.yaw - g.rotation.y), Math.cos(visual.target.yaw - g.rotation.y));
      g.rotation.y += dyaw * k;
      const gap = Math.hypot(visual.target.x - g.position.x, visual.target.z - g.position.z);
      const moving = visual.target.moving || gap > 0.05;
      if (!reduced) {
        if (moving) {
          visual.inner.position.y = Math.abs(Math.sin(t * 9 + visual.key)) * 0.07;
          visual.inner.rotation.z = Math.sin(t * 9 + visual.key) * 0.05;
        } else {
          visual.inner.position.y = 0.012 + Math.sin(t * 2 + visual.key) * 0.012;
          visual.inner.rotation.z = 0;
        }
      }
      place(visual.label, g.position.x, 2.12, g.position.z, "above");
    }
  }

  const tourRoomAt = (x: number, z: number) => {
    const fixed = EDITABLE_ROOMS.find((key) => {
      const room = layout.rooms[key];
      return x >= room.x - room.width / 2 && x <= room.x + room.width / 2 &&
        z >= room.z - room.depth / 2 && z <= room.z + room.depth / 2;
    });
    if (fixed) return fixed;
    const custom = layout.customRooms.find((room) =>
      x >= room.x - room.width / 2 && x <= room.x + room.width / 2 &&
      z >= room.z - room.depth / 2 && z <= room.z + room.depth / 2,
    );
    if (custom) return custom.id;
    if (x >= 10 && x <= 14 && z >= 10.3 && z <= 15) return "smoking";
    if (x >= 0.3 && x <= 4 && z >= 9 && z <= 12.5) return "gate";
    return null;
  };

  const setTourKey = (key: string, pressed: boolean) => {
    if (!opts.tour) return;
    const input = opts.tour.inputRef.current;
    if (key === "w" || key === "arrowup" || key === "forward") input.forward = pressed;
    else if (key === "s" || key === "arrowdown" || key === "backward") input.backward = pressed;
    else if (key === "a" || key === "left") input.left = pressed;
    else if (key === "d" || key === "right") input.right = pressed;
    else if (key === "arrowleft" || key === "turnLeft") input.turnLeft = pressed;
    else if (key === "arrowright" || key === "turnRight") input.turnRight = pressed;
  };

  function updateTour(dt: number, t: number) {
    if (!opts.tour || !tourGuest) return;
    const input = opts.tour.inputRef.current;
    const turn = Number(input.turnRight) - Number(input.turnLeft);
    botSys.tourYaw -= turn * dt * 1.7;
    const forward = Number(input.forward) - Number(input.backward);
    const strafe = Number(input.right) - Number(input.left);
    const magnitude = Math.hypot(forward, strafe);
    const prevX = tourPosition[0];
    const prevZ = tourPosition[1];
    if (magnitude > 0) {
      const f = forward / magnitude;
      const s = strafe / magnitude;
      const dx = Math.sin(botSys.tourYaw) * f - Math.cos(botSys.tourYaw) * s;
      const dz = Math.cos(botSys.tourYaw) * f + Math.sin(botSys.tourYaw) * s;
      // Keep the route target above the router's short-distance cutoff at normal frame rates.
      const distance = Math.max(0.1, Math.min(0.24, 2.4 * dt));
      const destination: Pt = [tourPosition[0] + dx * distance, tourPosition[1] + dz * distance];
      destination[0] = Math.max(-22, Math.min(22, destination[0]));
      destination[1] = Math.max(-16, Math.min(22, destination[1]));
      const path = routeOffice(tourPosition, destination);
      let remaining = 2.4 * dt;
      for (const point of path) {
        const leg = Math.hypot(point[0] - tourPosition[0], point[1] - tourPosition[1]);
        if (leg < 1e-5) continue;
        const step = Math.min(remaining, leg);
        tourPosition[0] += ((point[0] - tourPosition[0]) / leg) * step;
        tourPosition[1] += ((point[1] - tourPosition[1]) / leg) * step;
        remaining -= step;
        if (remaining <= 1e-5) break;
      }
    }

    const tourMoving = magnitude > 0 && Math.hypot(tourPosition[0] - prevX, tourPosition[1] - prevZ) > 1e-4;
    const thirdPerson = input.view !== "first";
    if (tourGuestInner) tourGuestInner.visible = thirdPerson;
    if (botSys.tourGuestRing) {
      botSys.tourGuestRing.visible = thirdPerson;
      const ringMat = botSys.tourGuestRing.material as THREE.MeshBasicMaterial;
      ringMat.opacity = tourMoving ? 0.55 : 0.95;
    }

    if (botSys.tourGuestGlb) {
      if (tourGuestInner) {
        tourGuestInner.position.y = 0;
        tourGuestInner.rotation.z = 0;
      }
      const anim = tourMoving ? "Walk" : "Idle";
      const timeScale = computeAnimTimeScale({
        anim,
        simSpeed: 1,
        walkSpeed: tourMoving ? 2.4 : 0,
        reducedMotion: false,
      });
      botSys.tourGuestGlb.update(anim, dt, timeScale, reduced);
    } else if (tourGuestInner && !reduced) {
      if (tourMoving) {
        tourGuestInner.position.y = Math.abs(Math.sin(t * 9 + 0.5)) * 0.07;
        tourGuestInner.rotation.z = Math.sin(t * 9 + 0.5) * 0.05;
      } else {
        tourGuestInner.position.y = 0.012 + Math.sin(t * 2 + 0.5) * 0.012;
        tourGuestInner.rotation.z = 0;
      }
    }

    tourGuest.position.set(tourPosition[0], 0, tourPosition[1]);
    tourGuest.rotation.y = botSys.tourYaw;
    const roomId = tourRoomAt(tourPosition[0], tourPosition[1]);
    if (roomId !== botSys.tourRoom) {
      botSys.tourRoom = roomId;
      if (roomId) {
        const room = ROOMS[roomId];
        const custom = layout.customRooms.find((entry) => entry.id === roomId);
        const workstations = custom ? slotsFor(layout, custom.id).length : 0;
        const furnishings = custom ? layout.objects.filter((object) => object.room === custom.id).length : 0;
        const customDescription = custom
          ? `${custom.name} is a custom room in the office with ${workstations} workstation${workstations === 1 ? "" : "s"} and ${furnishings} furnishing${furnishings === 1 ? "" : "s"}.`
          : null;
        opts.tour.onRoomEnter({
          id: roomId,
          name: room?.name ?? custom?.name ?? "Office room",
          description: room?.blurb ?? customDescription ?? "This is part of the office.",
        });
      } else {
        opts.tour.onRoomEnter(null);
      }
    }
  }

  return { presenceBotTargets, syncRemotePresences, updateRemotePresences, setTourKey, updateTour };
}
