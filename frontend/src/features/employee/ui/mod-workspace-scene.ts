import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS3DObject, CSS3DRenderer } from "three/examples/jsm/renderers/CSS3DRenderer.js";
import type { ModWorkspaceTelemetrySnapshot } from "@/features/employee/domain/mod-workspace-format";
import type { ModWorkspaceWidget } from "@/features/employee/domain/mod-workspace-widget-plan";
import type { ThemeSettings } from "@/components/layout/theme";
import type { MapCoordinates, Props, SceneActions, SceneHandles, WidgetSurface } from "./mod-workspace-types";
import { getWorkspacePalette } from "./mod-workspace-canvas";
import { createWidgetSurface, drawWidgetCanvas } from "./mod-workspace-widgets";
import { buildStaticScene } from "./mod-workspace-static";
import { applySceneTheme } from "./mod-workspace-theme";

/**
 * Scene orchestration for the MOD workspace holographic table:
 * renderer/camera/controls setup, lights, widget placement, pointer
 * interaction, the animation loop, and disposal. The static dressing
 * and theme repaint live in their own modules (slice 4ae).
 */
export function createScene(host: HTMLDivElement, data: Props, widgets: ModWorkspaceWidget[], telemetry: ModWorkspaceTelemetrySnapshot, report: string, coordinates: MapCoordinates, theme: ThemeSettings, actions: React.MutableRefObject<SceneActions>, handlesRef: React.MutableRefObject<SceneHandles | null>) {
  const palette = getWorkspacePalette(theme);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(palette.background);
  scene.fog = new THREE.FogExp2(palette.fog, palette.light ? 0.012 : 0.027);
  const camera = new THREE.PerspectiveCamera(39, (host.clientWidth || innerWidth) / (host.clientHeight || innerHeight), 0.1, 90);
  camera.position.set(0, 10.8, 17.4);
  camera.lookAt(0, 1.8, 0);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  renderer.setSize(host.clientWidth || innerWidth, host.clientHeight || innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.13;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none";
  host.appendChild(renderer.domElement);
  const cssRenderer = new CSS3DRenderer();
  cssRenderer.setSize(host.clientWidth || innerWidth, host.clientHeight || innerHeight);
  cssRenderer.domElement.style.cssText = "position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:1";
  host.appendChild(cssRenderer.domElement);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.7, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.minDistance = 8;
  controls.maxDistance = 27;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.update();

  const hemisphere = new THREE.HemisphereLight(palette.light ? 0xffffff : palette.accent, palette.light ? 0x77839b : 0x10202a, palette.light ? 1.7 : 1.55);
  scene.add(hemisphere);
  const key = new THREE.DirectionalLight(palette.light ? 0xffffff : 0xe0f8ff, palette.light ? 2.5 : 3.1);
  key.position.set(-4.5, 12, 8);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  scene.add(key);
  const cyanLight = new THREE.PointLight(palette.accent, palette.light ? 1.5 : 3.4, 13);
  cyanLight.position.set(-3, 3.6, 1.5);
  scene.add(cyanLight);
  const violetLight = new THREE.PointLight(palette.accentSecondary, palette.light ? 1.1 : 2.2, 12);
  violetLight.position.set(3.5, 4, -2.5);
  scene.add(violetLight);
  const { floor, tableBase, tableTop, gridCtx, gridTexture, tableGrid, energyRings, core, coreOuter, coreInner, beam, particleMaterial, particleField, particleGeometry } = buildStaticScene(scene, palette);
  const widgetSurfaces = new Map<string, WidgetSurface>();
  widgets.forEach((widget, index) => widgetSurfaces.set(widget.id, createWidgetSurface(scene, widget, index, widgets.length, data, telemetry, report, coordinates, 0, palette)));

  const updateSceneTheme = (themeSettings: ThemeSettings) => {
    applySceneTheme(themeSettings, { scene, floor, tableBase, tableTop, hemisphere, key, cyanLight, violetLight, gridCtx, gridTexture, tableGrid, energyRings, coreOuter, coreInner, beam, core, particleMaterial, particleField, particleGeometry, widgetSurfaces, data, telemetry, report, coordinates });
  };

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerDown: { x: number; y: number } | null = null;
  let hoveredId: string | null = null;
  const findWidget = (event: PointerEvent) => {
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(scene.children, true).find((entry) => typeof entry.object.userData.widgetId === "string");
    return hit?.object.userData.widgetId as string | undefined ?? null;
  };
  const onPointerDown = (event: PointerEvent) => { pointerDown = { x: event.clientX, y: event.clientY }; };
  const onPointerMove = (event: PointerEvent) => {
    const id = findWidget(event);
    renderer.domElement.style.cursor = id ? "pointer" : "grab";
    if (id === hoveredId) return;
    hoveredId = id;
    actions.current.hoverWidget(id);
  };
  const onPointerUp = (event: PointerEvent) => {
    if (!pointerDown || Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) > 7) { pointerDown = null; return; }
    pointerDown = null;
    const id = findWidget(event);
    if (id) actions.current.openWidget(id);
  };
  const onPointerLeave = () => { hoveredId = null; actions.current.hoverWidget(null); };
  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  renderer.domElement.addEventListener("pointermove", onPointerMove);
  renderer.domElement.addEventListener("pointerup", onPointerUp);
  renderer.domElement.addEventListener("pointercancel", onPointerUp);
  renderer.domElement.addEventListener("pointerleave", onPointerLeave);

  const resize = new ResizeObserver(() => {
    const width = host.clientWidth || innerWidth;
    const height = host.clientHeight || innerHeight;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    cssRenderer.setSize(width, height);
  });
  resize.observe(host);
  let animationFrame = 0;
  let disposed = false;
  const clock = new THREE.Clock();
  const animate = () => {
    if (disposed) return;
    animationFrame = requestAnimationFrame(animate);
    const delta = clock.getDelta();
    const elapsed = clock.elapsedTime;
    coreOuter.rotation.y += 0.004;
    coreOuter.rotation.x += 0.0014;
    coreInner.rotation.y -= 0.006;
    coreInner.scale.setScalar(0.82 + Math.sin(elapsed * 2.2) * 0.07);
    energyRings.rotation.y += 0.0009;
    particleField.rotation.y += 0.00012;
    const raisedSurface = Array.from(widgetSurfaces.values()).find((surface) => surface.group.userData.active);
    const raisedCustomWidget = raisedSurface?.widget.kind === "custom";
    for (const { group } of widgetSurfaces.values()) {
      const progress = THREE.MathUtils.damp(group.userData.openProgress as number, group.userData.active ? 1 : 0, 5.5, delta);
      group.userData.openProgress = progress;
      const restPosition = group.userData.restPosition as THREE.Vector3;
      const popupPosition = group.userData.popupPosition as THREE.Vector3;
      group.position.lerpVectors(restPosition, popupPosition, progress);
      const facingYaw = Math.atan2(camera.position.x - popupPosition.x, camera.position.z - popupPosition.z);
      group.rotation.x = -Math.PI / 2 + progress * Math.PI / 2;
      group.rotation.y = facingYaw * progress;
      group.scale.setScalar(1 + progress * 0.32);
      const displayObject = group.userData.displayObject as CSS3DObject | undefined;
      if (displayObject) displayObject.visible = true;
      const displayOverlayObject = group.userData.displayOverlayObject as CSS3DObject | undefined;
      if (displayOverlayObject) displayOverlayObject.visible = group.userData.active;
      const clickMask = group.userData.clickMask as THREE.Mesh | undefined;
      if (clickMask) clickMask.visible = !group.userData.active;
    }
    controls.update();
    renderer.render(scene, camera);
    cssRenderer.render(scene, camera);
    const raisedDisplay = raisedCustomWidget ? raisedSurface?.displayFrame : raisedSurface?.displayOverlay;
    if (raisedDisplay?.parentElement && raisedDisplay.parentElement.lastElementChild !== raisedDisplay) raisedDisplay.parentElement.appendChild(raisedDisplay);
  };
  animate();
  handlesRef.current = {
    widgets: widgetSurfaces,
    setActiveWidget: (id) => {
      for (const [widgetId, surface] of widgetSurfaces) {
        const active = widgetId === id;
        surface.group.userData.active = active;
        for (const mesh of [surface.frameMesh, surface.faceMesh, surface.glowMesh]) {
          mesh.renderOrder = active ? 100 : 0;
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const material of materials) {
            material.depthTest = true;
            material.depthWrite = mesh !== surface.glowMesh;
            material.transparent = mesh === surface.glowMesh;
            material.needsUpdate = true;
          }
        }
      }
    },
    updateWidgets: (state) => {
      for (const [id, surface] of widgetSurfaces) {
        const active = state.activeWidgetId === id;
        drawWidgetCanvas(surface.canvas, surface.widget, state.telemetry, state.botName, state.botTitle, state.report, state.coordinates, active, state.hoveredWidgetId === id, state.tick, state.palette);
        surface.texture.needsUpdate = true;
        if (surface.displayOverlay) surface.displayOverlay.style.backgroundImage = `url(\"${surface.canvas.toDataURL()}\")`;
      }
    },
    updateTheme: updateSceneTheme,
  };

  return () => {
    disposed = true;
    cancelAnimationFrame(animationFrame);
    resize.disconnect();
    controls.dispose();
    renderer.domElement.removeEventListener("pointerdown", onPointerDown);
    renderer.domElement.removeEventListener("pointermove", onPointerMove);
    renderer.domElement.removeEventListener("pointerup", onPointerUp);
    renderer.domElement.removeEventListener("pointercancel", onPointerUp);
    renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
    for (const surface of widgetSurfaces.values()) {
      if (surface.displayFrame) { surface.displayFrame.src = "about:blank"; surface.displayFrame.srcdoc = ""; }
    }
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Points)) return;
      object.geometry.dispose();
      const material = object.material;
      for (const entry of Array.isArray(material) ? material : [material]) {
        if ("map" in entry && entry.map instanceof THREE.Texture) entry.map.dispose();
        entry.dispose();
      }
    });
    gridTexture.dispose();
    particleGeometry.dispose();
    particleMaterial.dispose();
    renderer.dispose();
    renderer.domElement.remove();
    cssRenderer.domElement.remove();
    handlesRef.current = null;
  };
}
