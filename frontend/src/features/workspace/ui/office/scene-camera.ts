import * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Spot } from "@/features/workspace";
import { resolvePick, screenHintLabel, type ScenePick } from "./scene-pick";
import type { createOfficeBots } from "./scene-bots";
import type { createWorkstation } from "./scene-workstation";
import type { OfficeOptions } from "./scene-types";

interface CameraDeps {
  host: HTMLElement;
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  opts: OfficeOptions;
  reduced: boolean;
  screenHits: THREE.Object3D[];
  screenHint: HTMLElement | null;
  botSys: ReturnType<typeof createOfficeBots>;
  workSpot: Spot | null;
  walker: ReturnType<typeof createWorkstation>["walker"];
}

/**
 * Camera rig and pointer interaction: home views per aspect, fly-to
 * transitions, resize handling, the initial workstation/walk framing, and
 * pick/hover/drag pointer routing. Extracted verbatim from scene.ts
 * createOffice (slice 4v stage 4); selection/hover/fly `let` state crosses
 * through accessors on the returned handle (camRig).
 */
export function createCameraRig(deps: CameraDeps) {
  const { host, renderer, camera, controls, opts, reduced, screenHits, screenHint, botSys, workSpot, walker } = deps;
  const { hitMeshes, botById } = botSys;

  /* ---------- camera + interaction ---------- */

  const size = { w: 1, h: 1 };
  // Wide canvases look at the building from the front; tall (phone) canvases look along its
  // long axis so the whole floor plan still fills the width.
  const LANDSCAPE_DIR = new THREE.Vector3(-0.22, 0.74, 0.64).normalize();
  const PORTRAIT_DIR = new THREE.Vector3(-0.66, 0.74, 0.07).normalize();
  const LANDSCAPE_TARGET = new THREE.Vector3(0, 0, 1);
  const PORTRAIT_TARGET = new THREE.Vector3(-3.5, 0, -0.5);
  const aspectOf = () => size.w / Math.max(size.h, 1);
  const homeDir = () => (aspectOf() < 1 ? PORTRAIT_DIR : LANDSCAPE_DIR);
  const homeTarget = () => (aspectOf() < 1 ? PORTRAIT_TARGET : LANDSCAPE_TARGET);
  const homeDistance = () => (aspectOf() < 1 ? Math.min(125, 64 / aspectOf()) : 54 * Math.max(1, 1.5 / aspectOf()));

  let fly: { target: THREE.Vector3; pos: THREE.Vector3 } | null = null;

  function flyTo(target: THREE.Vector3, dist: number, dir?: THREE.Vector3) {
    const d = (dir ?? camera.position.clone().sub(controls.target)).clone().normalize();
    if (d.y < 0.45) d.set(d.x, 0.6, d.z).normalize();
    const pos = target.clone().add(d.multiplyScalar(dist));
    if (reduced) {
      controls.target.copy(target);
      camera.position.copy(pos);
      fly = null;
    } else {
      fly = { target: target.clone(), pos };
    }
  }

  function resize() {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    size.w = w;
    size.h = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  if (workSpot && !walker) {
    // Third person: behind the employee's shoulder, looking at the desk and the assistant beside it.
    const fx = Math.sin(workSpot.face);
    const fz = Math.cos(workSpot.face);
    camera.position.set(workSpot.x - fx * 2.4, 1.95, workSpot.z - fz * 2.4);
    controls.target.set(workSpot.x, 0.85, workSpot.z);
    controls.minDistance = 1.2;
    controls.maxDistance = 5.5;
    controls.minPolarAngle = 0.4;
    controls.maxPolarAngle = 1.35;
    controls.enablePan = false;
    const baseAz = Math.atan2(camera.position.x - workSpot.x, camera.position.z - workSpot.z);
    controls.minAzimuthAngle = baseAz - 1.25;
    controls.maxAzimuthAngle = baseAz + 1.25;
  } else if (walker) {
    // Behind the employee's shoulder, third-person by default; W/A/S/D drives from there.
    const fx = Math.sin(walker.yaw);
    const fz = Math.cos(walker.yaw);
    camera.position.set(workSpot!.x - fx * 7.5, 4.4, workSpot!.z - fz * 7.5);
    controls.target.set(workSpot!.x, 1.0, workSpot!.z);
    controls.enabled = false;
    renderer.domElement.tabIndex = 0;
    renderer.domElement.style.outline = "none";
  } else {
    controls.target.copy(homeTarget());
    camera.position.copy(homeTarget()).add(homeDir().clone().multiplyScalar(homeDistance()));
  }

  const observer = new ResizeObserver(resize);
  observer.observe(host);
  controls.addEventListener("start", () => {
    fly = null;
  });

  let selectedId: number | null = null;
  let hoverId: number | null = null;
  /** The dashboard screen the pointer is over, so the hint can be placed over it. */
  let hoverScreen: THREE.Object3D | null = null;
  let activeRoom: string | null = null;

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pickAt(clientX: number, clientY: number): ScenePick | null {
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return resolvePick(
      raycaster.intersectObjects(hitMeshes, false),
      screenHits.length ? raycaster.intersectObjects(screenHits, false) : [],
      (id) => Boolean(botById.get(id)?.group.visible),
    );
  }

  let down: { x: number; y: number } | null = null;
  const dragState = () => (walker ? walker.drag : botSys.tourDrag);
  const setDragState = (value: { x: number; y: number } | null) => {
    if (walker) walker.drag = value;
    else botSys.tourDrag = value;
  };
  const onDown = (e: PointerEvent) => {
    if (opts.tour || walker) {
      renderer.domElement.focus();
      setDragState({ x: e.clientX, y: e.clientY });
      return;
    }
    down = { x: e.clientX, y: e.clientY };
  };
  const onUp = (e: PointerEvent) => {
    if (opts.tour || walker) {
      setDragState(null);
      return;
    }
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 6) return;
    const pick = pickAt(e.clientX, e.clientY);
    if (!pick) {
      // Clicking empty office floor deselects the active bot so it sits back down to work.
      opts.onPickEmpty?.();
      return;
    }
    if (pick.kind === "agent") opts.onPickAgent(pick.id);
    else opts.onPickScreen?.(pick.href);
  };
  let lastHover = 0;
  const onMove = (e: PointerEvent) => {
    if (opts.tour || walker) {
      const drag = dragState();
      if (drag) {
        const delta = (e.clientX - drag.x) * 0.006;
        if (walker) walker.yaw -= delta;
        else botSys.tourYaw -= delta;
        setDragState({ x: e.clientX, y: e.clientY });
      }
      return;
    }
    if (e.pointerType === "touch") return;
    const now = performance.now();
    if (now - lastHover < 50) return;
    lastHover = now;
    const pick = e.buttons ? null : pickAt(e.clientX, e.clientY);
    hoverId = pick?.kind === "agent" ? pick.id : null;
    hoverScreen = pick?.kind === "screen" ? pick.mesh : null;
    renderer.domElement.style.cursor = pick ? "pointer" : "grab";
    if (screenHint) {
      if (pick?.kind === "screen") {
        const label = screenHintLabel(pick.href);
        if (screenHint.textContent !== label) screenHint.textContent = label;
      } else if (screenHint.textContent) {
        screenHint.textContent = "";
      }
    }
  };
  const onLeave = () => {
    hoverId = null;
    hoverScreen = null;
    botSys.tourDrag = null;
    if (walker) walker.drag = null;
  };
  renderer.domElement.style.cursor = "grab";
  renderer.domElement.addEventListener("pointerdown", onDown);
  renderer.domElement.addEventListener("pointerup", onUp);
  renderer.domElement.addEventListener("pointermove", onMove);
  renderer.domElement.addEventListener("pointerleave", onLeave);

  return {
    size,
    homeDir,
    homeTarget,
    homeDistance,
    flyTo,
    observer,
    onDown,
    onUp,
    onMove,
    onLeave,
    get fly() { return fly; },
    set fly(value: { target: THREE.Vector3; pos: THREE.Vector3 } | null) { fly = value; },
    get selectedId() { return selectedId; },
    set selectedId(value: number | null) { selectedId = value; },
    get hoverId() { return hoverId; },
    set hoverId(value: number | null) { hoverId = value; },
    get hoverScreen() { return hoverScreen; },
    set hoverScreen(value: THREE.Object3D | null) { hoverScreen = value; },
    get activeRoom() { return activeRoom; },
    set activeRoom(value: string | null) { activeRoom = value; },
  };
}
