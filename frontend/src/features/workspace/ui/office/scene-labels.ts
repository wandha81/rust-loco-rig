import * as THREE from "three";
import {
  EDITABLE_ROOMS,
  ROOM_MARKERS,
  type EditableRoomKey,
  type OfficeLayoutConfig,
  type Pt,
} from "@/features/workspace";
import type { OfficeOptions } from "./scene-types";

interface LabelsDeps {
  host: HTMLElement;
  layout: OfficeLayoutConfig;
  opts: OfficeOptions;
  transformPoint: (roomKey: string, x: number, z: number) => Pt;
}

/**
 * Builds the DOM room labels, screen hint pill, and room/area markers over
 * the canvas. Extracted verbatim from scene.ts createOffice (slice 4u
 * stage 3); the elements are returned for the interaction/tick sections.
 */
export function buildOfficeLabels(deps: LabelsDeps) {
  const { host, layout, opts, transformPoint } = deps;

  /* ---------- labels ---------- */

  const labels = document.createElement("div");
  labels.className = "office-labels";
  labels.dataset.compact = "0";
  host.appendChild(labels);

  /**
   * Hint shown over a dashboard screen while the pointer is on it. It is decorative and never
   * takes the click itself (the room panel carries the keyboard-reachable button), so it is
   * hidden from assistive technology and from pointer events.
   */
  const screenHint = opts.onPickScreen ? document.createElement("div") : null;
  if (screenHint) {
    screenHint.className = "office-screen-hint";
    screenHint.setAttribute("aria-hidden", "true");
    screenHint.style.display = "none";
    labels.appendChild(screenHint);
  }

  const markers = ROOM_MARKERS.map((baseRoom) => {
    const room = EDITABLE_ROOMS.includes(baseRoom.key as EditableRoomKey) && baseRoom.marker
      ? { ...baseRoom, marker: transformPoint(baseRoom.key, baseRoom.marker[0], baseRoom.marker[1]), rect: (() => { const r = layout.rooms[baseRoom.key as EditableRoomKey]; return [r.x - r.width / 2, r.z - r.depth / 2, r.x + r.width / 2, r.z + r.depth / 2] as [number, number, number, number]; })() }
      : baseRoom;
    const el = document.createElement("button");
    el.type = "button";
    el.className = "office-marker";
    el.setAttribute("aria-label", `${room.name}: show details`);
    const full = document.createElement("span");
    full.className = "full";
    full.textContent = room.name;
    const short = document.createElement("span");
    short.className = "short";
    short.textContent = room.short;
    el.append(full, short);
    el.addEventListener("click", () => opts.onPickRoom(room.key));
    labels.appendChild(el);
    return { el, room };
  });

  /** User-added rooms are not in the fixed plan, so they get their own pickable marker. */
  const areaMarkers = (layout.customRooms ?? []).map((room) => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "office-marker";
    el.setAttribute("aria-label", `${room.name}: show details`);
    const full = document.createElement("span");
    full.className = "full";
    full.textContent = room.name;
    const short = document.createElement("span");
    short.className = "short";
    short.textContent = room.name.slice(0, 6);
    el.append(full, short);
    el.addEventListener("click", () => (opts.onPickArea ?? opts.onPickRoom)(room.id));
    labels.appendChild(el);
    return { el, id: room.id, x: room.x, z: room.z };
  });

  return { labels, screenHint, markers, areaMarkers };
}


export type LabelPlacer = (el: HTMLElement, x: number, y: number, z: number, anchor: "above" | "center" | "below") => void;
export type LabelHider = (el: HTMLElement) => void;

/**
 * Projects world positions to screen-space label transforms, hiding labels
 * that leave the viewport. Extracted from the scene.ts frame loop (slice 4v
 * stage 4) so the presence pass places remote labels through the same helper
 * as bot tags and room markers.
 */
export function createLabelPlacer(deps: { camera: THREE.Camera; size: { w: number; h: number } }): { place: LabelPlacer; hide: LabelHider } {
  const { camera, size } = deps;
  const v = new THREE.Vector3();
  const shown = new WeakMap<HTMLElement, boolean>();
  function hide(el: HTMLElement) {
    if (shown.get(el) === false) return;
    shown.set(el, false);
    el.style.display = "none";
  }
  function place(el: HTMLElement, x: number, y: number, z: number, anchor: "above" | "center" | "below") {
    v.set(x, y, z).project(camera);
    if (v.z > 1 || v.z < -1 || Math.abs(v.x) > 1.15 || Math.abs(v.y) > 1.15) {
      hide(el);
      return;
    }
    if (shown.get(el) !== true) {
      shown.set(el, true);
      el.style.display = "";
    }
    const sx = (v.x * 0.5 + 0.5) * size.w;
    const sy = (-v.y * 0.5 + 0.5) * size.h;
    const shift = anchor === "above" ? "-100%" : anchor === "below" ? "0%" : "-50%";
    const py = anchor === "above" ? sy - 8 : anchor === "below" ? sy + 9 : sy;
    el.style.transform = `translate(-50%, ${shift}) translate(${sx.toFixed(1)}px, ${py.toFixed(1)}px)`;
  }

  return { place, hide };
}
