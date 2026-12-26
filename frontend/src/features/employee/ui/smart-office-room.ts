import * as THREE from "three";
import { CSS3DRenderer } from "three/examples/jsm/renderers/CSS3DRenderer.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { EmployeeWorkstationProjection, SmartRoomItemType, SmartWorkstationPreferences } from "@/features/employee";
import { clampSmartRoomItem } from "@/features/employee/domain/workstation-preferences";
import type { AvatarAgent } from "@/features/workspace/ui/office/avatar-mesh";
import { attachPhotorealAvatars, makeAvatarFigure, type PhotorealAvatarSet } from "./employee-avatar-glb";
import { createBotGlbPool } from "@/features/workspace/ui/office/bot-glb";
import type { TourAgentDTO } from "@/features/agents";
import { FAIRIES, ITEM_FOOTPRINTS, THEMES, type SceneCallbacks } from "./smart-office-types";
import { addBox, createLabel, makeFairy } from "./smart-office-helpers";
import { createFurniture } from "./smart-office-furniture";

/**
 * The smart office room builder: renderer, room shell, furniture
 * placement, avatars, and the animation loop. Extracted verbatim
 * from SmartVirtualOfficeScene (slice 4af).
 */
export function createRoom(
  host: HTMLDivElement,
  employee: EmployeeWorkstationProjection["employee"],
  orchestrator: TourAgentDTO,
  preferences: Pick<SmartWorkstationPreferences, "roomSizeMeters" | "fairyCount" | "roomTheme" | "roomItems">,
  callbacks: React.MutableRefObject<SceneCallbacks>,
  addTypeRef: React.MutableRefObject<SmartRoomItemType | null>,
  moveIdRef: React.MutableRefObject<string | null>,
  roomItemGroupsRef: React.MutableRefObject<Map<string, THREE.Group>>,
  chattingRef: React.MutableRefObject<boolean>,
): () => void {
  const palette = THEMES[preferences.roomTheme] ?? THEMES.mint;
  const materials = new Map<number, THREE.MeshStandardMaterial>();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(palette.wall);
  scene.fog = new THREE.Fog(palette.wall, 9, 22);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(host.clientWidth || window.innerWidth, host.clientHeight || window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.domElement.style.position = "absolute";
  renderer.domElement.style.inset = "0";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  host.appendChild(renderer.domElement);

  const cssRenderer = new CSS3DRenderer();
  cssRenderer.setSize(host.clientWidth || window.innerWidth, host.clientHeight || window.innerHeight);
  cssRenderer.domElement.style.position = "absolute";
  cssRenderer.domElement.style.inset = "0";
  cssRenderer.domElement.style.pointerEvents = "none";
  cssRenderer.domElement.style.overflow = "hidden";
  host.appendChild(cssRenderer.domElement);

  const camera = new THREE.PerspectiveCamera(42, (host.clientWidth || window.innerWidth) / (host.clientHeight || window.innerHeight), 0.1, 80);
  const half = preferences.roomSizeMeters / 2;
  camera.position.set(preferences.roomSizeMeters * 0.92, preferences.roomSizeMeters * 0.75, preferences.roomSizeMeters * 1.02);
  camera.lookAt(0, 1.15, 0);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.1, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = preferences.roomSizeMeters * 0.9;
  controls.maxDistance = preferences.roomSizeMeters * 2.55;
  controls.maxPolarAngle = Math.PI * 0.485;
  controls.update();

  scene.add(new THREE.HemisphereLight(0xeaf7ff, 0x7a6455, 2.15));
  const sun = new THREE.DirectionalLight(0xfff0d7, 2.6);
  sun.position.set(-3.5, 7, 4.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -half - 1;
  sun.shadow.camera.right = half + 1;
  sun.shadow.camera.top = half + 1;
  sun.shadow.camera.bottom = -half - 1;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  // Independent square room shell; furniture groups are editable, shell geometry is structural.
  addBox(scene, materials, preferences.roomSizeMeters, 0.16, preferences.roomSizeMeters, palette.floor, 0, -0.08, 0);
  addBox(scene, materials, preferences.roomSizeMeters, 3.25, 0.18, palette.trim, 0, 1.62, -half);
  addBox(scene, materials, 0.18, 3.25, preferences.roomSizeMeters, palette.wall, -half, 1.62, 0);
  addBox(scene, materials, 0.18, 3.25, preferences.roomSizeMeters, palette.wall, half, 1.62, 0);
  addBox(scene, materials, preferences.roomSizeMeters, 0.11, 0.12, palette.trim, 0, 3.24, half);
  addBox(scene, materials, 0.12, 0.11, preferences.roomSizeMeters, palette.trim, -half, 3.24, 0);
  addBox(scene, materials, 0.12, 0.11, preferences.roomSizeMeters, palette.trim, half, 3.24, 0);
  addBox(scene, materials, preferences.roomSizeMeters, 0.11, 0.12, palette.trim, 0, 3.24, -half);
  const grid = new THREE.GridHelper(preferences.roomSizeMeters, preferences.roomSizeMeters * 2, 0xffffff, 0xffffff);
  grid.position.y = 0.006;
  const gridMaterial = grid.material as THREE.Material;
  if ("opacity" in gridMaterial) {
    (gridMaterial as THREE.LineBasicMaterial).transparent = true;
    (gridMaterial as THREE.LineBasicMaterial).opacity = 0.19;
  }
  scene.add(grid);

  // Fixed architectural window; all loose accessories are represented by editable room items.
  const glassMaterial = new THREE.MeshStandardMaterial({ color: 0x9bd6ec, emissive: 0x5aa5c5, emissiveIntensity: 0.22, roughness: 0.25, metalness: 0.05 });
  const glass = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.12, 1.8), glassMaterial);
  glass.position.set(-half + 0.12, 2.02, 0.22);
  scene.add(glass);
  for (const z of [-0.72, 0.22, 1.12]) addBox(scene, materials, 0.09, 1.24, 0.08, 0xf4f0e5, -half + 0.08, 2.02, z);
  for (const y of [1.43, 2.61]) addBox(scene, materials, 0.09, 0.08, 1.88, 0xf4f0e5, -half + 0.08, y, 0.22);

  const frames: HTMLIFrameElement[] = [];
  const items = preferences.roomItems.map((item) => clampSmartRoomItem(item, preferences.roomSizeMeters));
  roomItemGroupsRef.current.clear();
  for (const item of items) {
    const group = createFurniture(item, materials, palette.rug, frames);
    roomItemGroupsRef.current.set(item.id, group);
    scene.add(group);
  }

  // Signed-in employee and RIMORA orchestrator identity remain visible and independent from fairy visuals.
  const boxFor = (p: THREE.Object3D, w: number, h: number, d: number, color: number, x: number, y: number, z: number) => addBox(p, materials, w, h, d, color, x, y, z);
  const humanAppearance: AvatarAgent = {
    id: orchestrator.id,
    gender: employee.gender === "female" ? "feminine" : employee.gender === "male" ? "masculine" : employee.gender,
    avatar: "", accent: employee.accent, isOwner: false, tier: "employee",
    shirtColor: employee.shirtColor, hairColor: employee.hairColor,
  };
  const { group: humanGroup, fallback: humanFallback } = makeAvatarFigure({ scene, boxFor, appearance: humanAppearance, scale: 0.88, position: [-0.86, 0, -0.27], label: employee.fullName.split(" ")[0] ?? "You", labelY: 2.42 });
  const { group: orchestratorGroup, fallback: orchestratorFallback } = makeAvatarFigure({ scene, boxFor, appearance: orchestrator, scale: 0.68, position: [1.85, 0, -0.15], label: `${orchestrator.name.split(" ")[0]} · RIMORA`, labelY: 1.68 });

  const photoreal: PhotorealAvatarSet = attachPhotorealAvatars(createBotGlbPool(), [
    { parent: humanGroup, fallback: humanFallback, gender: humanAppearance.gender, agent: { isOwner: false, tier: "employee", gender: humanAppearance.gender }, colors: { shirt: employee.shirtColor ?? "#56c9a0", hair: employee.hairColor ?? "#3c2f2a", tie: employee.accent ?? "#4fcb9b" }, phase: 0.37 },
    { parent: orchestratorGroup, fallback: orchestratorFallback, gender: orchestrator.gender, agent: { isOwner: orchestrator.isOwner, tier: orchestrator.tier, gender: orchestrator.gender }, colors: { shirt: orchestrator.shirtColor ?? "#3d7c86", hair: orchestrator.hairColor ?? "#3c2f2a", tie: orchestrator.accent ?? "#4fcb9b" }, phase: 0.71, talks: true },
  ]);

  const fairies: ReturnType<typeof makeFairy>[] = [];
  const placements = [[-1.65, 1.72, -0.08], [1.55, 1.9, 0.2], [0.12, 2.25, 0.65], [-1.92, 1.42, 1.05], [1.9, 1.6, 1.22], [0.7, 2.35, 1.7]];
  for (let i = 0; i < Math.min(6, Math.max(1, preferences.fairyCount)); i++) {
    const style = FAIRIES[i];
    const fairy = makeFairy(scene, materials, i, style.name, style.color, style.wing);
    const position = placements[i];
    fairy.root.position.set(position[0], position[1], position[2]);
    fairy.baseY = position[1];
    fairies.push(fairy);
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let pointerStart: { x: number; y: number } | null = null;
  const onPointerDown = (event: PointerEvent) => { pointerStart = { x: event.clientX, y: event.clientY }; };
  const onClick = (event: MouseEvent) => {
    if (pointerStart && Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 7) return;
    pointerStart = null;
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const addType = addTypeRef.current;
    const moveId = moveIdRef.current;
    if (addType || moveId) {
      const point = new THREE.Vector3();
      if (raycaster.ray.intersectPlane(floor, point)) callbacks.current.onFloorClick(point.x, point.z);
      return;
    }
    const hit = raycaster.intersectObjects(scene.children, true).find((entry) => typeof entry.object.userData.smartRoomItemId === "string");
    if (hit) callbacks.current.onItemClick(hit.object.userData.smartRoomItemId as string, event.clientX, event.clientY);
  };
  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  renderer.domElement.addEventListener("click", onClick);

  const resizeObserver = new ResizeObserver(() => {
    const width = host.clientWidth || window.innerWidth;
    const height = host.clientHeight || window.innerHeight;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    cssRenderer.setSize(width, height);
  });
  resizeObserver.observe(host);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clock = new THREE.Clock();
  let frame = 0;
  let disposed = false;
  const animate = () => {
    if (disposed) return;
    frame = window.requestAnimationFrame(animate);
    const dt = clock.getDelta();
    const elapsed = clock.elapsedTime;
    photoreal.update(dt, reducedMotion, chattingRef.current);
    if (!reducedMotion) {
      for (const fairy of fairies) {
        fairy.root.position.y = fairy.baseY + Math.sin(elapsed * 1.7 + fairy.phase) * 0.07;
        fairy.root.rotation.y = Math.sin(elapsed * 0.75 + fairy.phase) * 0.12;
        fairy.leftWing.rotation.z = Math.sin(elapsed * 11 + fairy.phase) * 0.52 - 0.18;
        fairy.rightWing.rotation.z = -Math.sin(elapsed * 11 + fairy.phase) * 0.52 + 0.18;
      }
    }
    controls.update();
    renderer.render(scene, camera);
    cssRenderer.render(scene, camera);
  };
  animate();

  return () => {
    disposed = true;
    photoreal.dispose();
    roomItemGroupsRef.current.clear();
    window.cancelAnimationFrame(frame);
    renderer.domElement.removeEventListener("pointerdown", onPointerDown);
    renderer.domElement.removeEventListener("click", onClick);
    resizeObserver.disconnect();
    controls.dispose();
    for (const iframe of frames) {
      iframe.srcdoc = "";
      iframe.remove();
    }
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Sprite || object instanceof THREE.Line)) return;
      object.geometry?.dispose();
      const material = object.material;
      for (const item of Array.isArray(material) ? material : [material]) {
        if ("map" in item && item.map instanceof THREE.Texture) item.map.dispose();
        item.dispose();
      }
    });
    for (const material of materials.values()) material.dispose();
    glassMaterial.dispose();
    renderer.dispose();
    renderer.domElement.remove();
    cssRenderer.domElement.remove();
  };
}
