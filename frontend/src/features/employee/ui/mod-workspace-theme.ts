import * as THREE from "three";
import type { ModWorkspaceTelemetrySnapshot } from "@/features/employee/domain/mod-workspace-format";
import type { ThemeSettings } from "@/components/layout/theme";
import { getWorkspacePalette, setCustomWidgetDocument, widgetAccent } from "./mod-workspace-canvas";
import { drawWidgetCanvas } from "./mod-workspace-widgets";
import type { MapCoordinates, Props, WidgetSurface } from "./mod-workspace-types";
import type { ModWorkspaceStaticScene } from "./mod-workspace-static";

/** References the scene theme application paints into. */
export interface SceneThemeRefs extends ModWorkspaceStaticScene {
  scene: THREE.Scene;
  hemisphere: THREE.HemisphereLight;
  key: THREE.DirectionalLight;
  cyanLight: THREE.PointLight;
  violetLight: THREE.PointLight;
  widgetSurfaces: Map<string, WidgetSurface>;
  data: Props;
  telemetry: ModWorkspaceTelemetrySnapshot;
  report: string;
  coordinates: MapCoordinates;
}

/**
 * Repaints every scene material for a theme switch. Extracted verbatim
 * from createScene's updateSceneTheme closure (slice 4ae); the palette
 * recomputation stays the first statement.
 */
export function applySceneTheme(themeSettings: ThemeSettings, refs: SceneThemeRefs) {
  const { scene, floor, tableBase, tableTop, hemisphere, key, cyanLight, violetLight, gridCtx, gridTexture, tableGrid, energyRings, coreOuter, coreInner, beam, core, particleMaterial, widgetSurfaces, data, telemetry, report, coordinates } = refs;
  let palette = getWorkspacePalette(themeSettings);
  scene.background = new THREE.Color(palette.background);
  (scene.fog as THREE.FogExp2).color.set(palette.fog);
  (floor.material as THREE.MeshStandardMaterial).color.set(palette.floor);
  const baseMaterial = tableBase.material as THREE.MeshStandardMaterial;
  baseMaterial.color.set(palette.tableBase);
  baseMaterial.emissive.set(palette.light ? "#ffffff" : palette.accent);
  baseMaterial.metalness = palette.light ? 0.24 : 0.94;
  baseMaterial.roughness = palette.light ? 0.45 : 0.24;
  const topMaterial = tableTop.material as THREE.MeshPhysicalMaterial;
  topMaterial.color.set(palette.tableTop);
  topMaterial.metalness = palette.light ? 0.18 : 0.52;
  topMaterial.roughness = palette.light ? 0.42 : 0.12;
  hemisphere.color.set(palette.light ? "#ffffff" : palette.accent);
  hemisphere.groundColor.set(palette.light ? "#77839b" : palette.floor);
  hemisphere.intensity = palette.light ? 1.7 : 1.55;
  key.color.set(palette.light ? "#ffffff" : "#e0f8ff");
  key.intensity = palette.light ? 2.5 : 3.1;
  cyanLight.color.set(palette.accent);
  cyanLight.intensity = palette.light ? 1.5 : 3.4;
  violetLight.color.set(palette.accentSecondary);
  violetLight.intensity = palette.light ? 1.1 : 2.2;
  if (gridCtx) {
    gridCtx.globalAlpha = 1;
    gridCtx.fillStyle = palette.tableTop;
    gridCtx.fillRect(0, 0, 1024, 1024);
    gridCtx.strokeStyle = palette.grid;
    gridCtx.lineWidth = 2;
    for (let x = 0; x <= 1024; x += 64) { gridCtx.beginPath(); gridCtx.moveTo(x, 0); gridCtx.lineTo(x, 1024); gridCtx.stroke(); }
    for (let y = 0; y <= 1024; y += 64) { gridCtx.beginPath(); gridCtx.moveTo(0, y); gridCtx.lineTo(1024, y); gridCtx.stroke(); }
    gridCtx.strokeStyle = palette.accentSecondary;
    gridCtx.globalAlpha = 0.38;
    gridCtx.beginPath(); gridCtx.arc(512, 512, 450, 0, Math.PI * 2); gridCtx.stroke();
    gridCtx.globalAlpha = 1;
    gridTexture.needsUpdate = true;
  }
  (tableGrid.material as THREE.MeshBasicMaterial).opacity = palette.light ? 0.28 : 0.7;
  energyRings.children.forEach((ring, index) => ((ring as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(index === 2 ? palette.accentSecondary : palette.accent));
  (coreOuter.material as THREE.MeshBasicMaterial).color.set(palette.accentSecondary);
  (coreInner.material as THREE.MeshBasicMaterial).color.set(palette.accent);
  (beam.material as THREE.MeshBasicMaterial).color.set(palette.accent);
  const coreLight = core.children.find((child) => child instanceof THREE.PointLight);
  if (coreLight instanceof THREE.PointLight) coreLight.color.set(palette.accentSecondary);
  particleMaterial.color.set(palette.accent);
  particleMaterial.opacity = palette.light ? 0.24 : 0.68;
  for (const surface of widgetSurfaces.values()) {
    const frameMaterial = surface.frameMesh.material as THREE.MeshPhysicalMaterial;
    frameMaterial.color.set(palette.light ? "#edf0f7" : palette.contrast ? "#07080a" : "#061825");
    frameMaterial.metalness = palette.light ? 0.18 : 0.74;
    frameMaterial.roughness = palette.light ? 0.42 : 0.2;
    (surface.glowMesh.material as THREE.MeshBasicMaterial).color.set(widgetAccent(surface.widget, palette));
    drawWidgetCanvas(surface.canvas, surface.widget, telemetry, data.botName, data.botTitle, report, coordinates, surface.group.userData.active as boolean, false, 0, palette);
    surface.texture.needsUpdate = true;
    if (surface.displayOverlay) {
      surface.displayOverlay.style.backgroundColor = palette.light ? palette.cardTop : palette.cardBottom;
      surface.displayOverlay.style.backgroundImage = `url(\"${surface.canvas.toDataURL()}\")`;
    }
    if (surface.displayFrame) {
      surface.displayFrame.style.background = palette.light ? palette.cardTop : palette.cardBottom;
      surface.displayFrame.style.backgroundColor = palette.light ? palette.cardTop : palette.cardBottom;
      surface.displayFrame.style.opacity = "1";
      if (surface.widget.renderMode !== "url") setCustomWidgetDocument(surface.displayFrame, surface.widget, { background: palette.light ? palette.cardTop : palette.cardBottom, text: palette.text });
    }
  }
}
