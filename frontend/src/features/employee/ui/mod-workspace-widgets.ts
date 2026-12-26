import * as THREE from "three";
import { CSS3DObject } from "three/examples/jsm/renderers/CSS3DRenderer.js";
import type { ModWorkspaceTelemetrySnapshot } from "@/features/employee/domain/mod-workspace-format";
import { type ModWorkspaceWidget, type ModWorkspaceWidgetKind, type ModWorkspaceWidgetRenderMode } from "@/features/employee/domain/mod-workspace-widget-plan";
import { drawProcessFlow, makeCanvas, makeTexture, roundedRect, setCustomWidgetDocument, text, widgetAccent, wrappedText } from "./mod-workspace-canvas";
import { WORKFLOW_BY_ID } from "./mod-workspace-types";
import type { MapCoordinates, Props, WidgetSurface, WorkspacePalette } from "./mod-workspace-types";

/**
 * 3D widget surfaces for the holographic table: card painting and the
 * mesh/CSS3D surface construction. Extracted verbatim (slice 4ae).
 */
export function drawWidgetCanvas(
  canvas: HTMLCanvasElement,
  widget: ModWorkspaceWidget,
  telemetry: ModWorkspaceTelemetrySnapshot,
  botName: string,
  botTitle: string,
  report: string,
  coordinates: MapCoordinates,
  active: boolean,
  hovered: boolean,
  tick: number,
  palette: WorkspacePalette,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const accent = widgetAccent(widget, palette);
  const metrics = telemetry.workflows.find((entry) => entry.workflow === widget.workflow);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = palette.cardBottom;
  ctx.fillRect(0, 0, w, h);
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, palette.cardTop);
  bg.addColorStop(1, palette.cardBottom);
  ctx.fillStyle = bg;
  ctx.shadowColor = accent;
  ctx.shadowBlur = active || hovered ? 24 : 8;
  roundedRect(ctx, 8, 8, w - 16, h - 16, 22);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = accent;
  ctx.globalAlpha = active ? 0.96 : hovered ? 0.78 : 0.52;
  ctx.lineWidth = active ? 4 : 2;
  roundedRect(ctx, 8, 8, w - 16, h - 16, 22);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.save();
  roundedRect(ctx, 20, 20, w - 40, h - 40, 14);
  ctx.clip();
  ctx.strokeStyle = palette.grid;
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  for (let y = 0; y < h; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  const scanY = 30 + ((tick * 9) % (h - 60));
  const scan = ctx.createLinearGradient(0, scanY - 15, 0, scanY + 15);
  scan.addColorStop(0, "rgba(85,233,255,0)"); scan.addColorStop(0.5, palette.light ? "rgba(80,96,160,.035)" : "rgba(85,233,255,.09)"); scan.addColorStop(1, "rgba(85,233,255,0)");
  ctx.fillStyle = scan; ctx.fillRect(0, scanY - 15, w, 30);
  ctx.restore();

  text(ctx, `${widget.kind.toUpperCase()} WIDGET`, 30, 44, 14, accent, 800);
  text(ctx, widget.agent === "linked" ? `MANAGER · ${botName.toUpperCase().slice(0, 24)}` : "MANAGER · UNASSIGNED", w - 30, 44, 12, palette.muted, 700, "right", 330);
  text(ctx, widget.title.toUpperCase(), 30, 84, active ? 29 : 26, palette.text, 800, "left", w - 60);
  wrappedText(ctx, widget.content || "No widget note configured.", 30, 116, w - 60, 18, 2, 15, palette.body, 600);

  if (widget.kind === "process") {
    text(ctx, `${metrics?.calls24h ?? 0}`, 32, 166, 46, palette.text, 800);
    text(ctx, "RECORDED CALLS · 24H", 34, 188, 12, palette.muted, 700);
    text(ctx, `${metrics?.averageLatencyMs ?? 0} ms`, w - 30, 166, 27, accent, 800, "right");
    text(ctx, "MEAN LATENCY", w - 30, 188, 12, palette.muted, 700, "right");
    drawProcessFlow(ctx, widget.workflow, 212, accent, active, palette);
    text(ctx, `${metrics?.state.toUpperCase() ?? "IDLE"} · ${WORKFLOW_BY_ID.get(widget.workflow)?.label.toUpperCase() ?? "PROCESS"}`, 30, 282, 11, palette.body, 700);
  } else if (widget.kind === "agent") {
    text(ctx, botName, 32, 168, 32, palette.text, 800, "left", w - 64);
    text(ctx, botTitle || "Linked employee assistant", 32, 198, 16, palette.body, 600, "left", w - 64);
    text(ctx, `${telemetry.calls24h} calls · ${telemetry.failures} non-success · ${telemetry.averageLatencyMs} ms mean`, 32, 238, 14, accent, 700, "left", w - 64);
    text(ctx, "SCOPED TO THE SIGNED-IN EMPLOYEE", 32, 276, 11, palette.muted, 700);
  } else if (widget.kind === "report") {
    const reportText = report.trim() || `Awaiting a read-only report from ${botName}.`;
    wrappedText(ctx, reportText, 32, 170, w - 64, 24, 4, 18, palette.body, 650);
    text(ctx, `OBSERVED · ${telemetry.calls24h} CALLS / 24H · ${telemetry.openTasks} OPEN TASKS`, 32, 276, 11, palette.muted, 700);
  } else if (widget.kind === "map") {
    text(ctx, `${coordinates.latitude.toFixed(4)}, ${coordinates.longitude.toFixed(4)}`, 32, 166, 27, palette.text, 800);
    text(ctx, coordinates.label.toUpperCase(), 32, 194, 13, palette.body, 700, "left", w - 64);
    ctx.strokeStyle = palette.grid;
    for (let x = 34; x < w - 30; x += 27) { ctx.beginPath(); ctx.moveTo(x, 220); ctx.lineTo(x, 260); ctx.stroke(); }
    for (let y = 222; y < 264; y += 14) { ctx.beginPath(); ctx.moveTo(32, y); ctx.lineTo(w - 32, y); ctx.stroke(); }
    ctx.fillStyle = accent; ctx.shadowColor = accent; ctx.shadowBlur = 18;
    ctx.beginPath(); ctx.arc(w / 2, 240, 5 + Math.sin(tick * 0.08) * 1.5, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
    text(ctx, "OPENSTREETMAP · LOCATION IS USER-SET", 32, 282, 11, palette.muted, 700);
  } else {
    text(ctx, `RENDER MODE · ${widget.renderMode.toUpperCase()}`, 32, 170, 20, palette.text, 800, "left", w - 64);
    text(ctx, "RAISE THIS WIDGET TO VIEW ITS CUSTOM DISPLAY", 32, 204, 13, accent, 700, "left", w - 64);
    text(ctx, "HTML, URL, SVG, AND MERMAID CONTENT RUN IN A SANDBOXED FRAME.", 32, 239, 12, palette.body, 600, "left", w - 64);
    text(ctx, widget.agent === "linked" ? `MANAGED BY ${botName.toUpperCase()}` : "MANAGER · UNASSIGNED", 32, 278, 11, palette.muted, 700, "left", w - 64);
  }
  if (active) text(ctx, "CLICK OR PRESS ESC TO LOWER WIDGET", w - 30, h - 18, 11, accent, 700, "right");
}

export function createWidgetSurface(scene: THREE.Scene, widget: ModWorkspaceWidget, index: number, count: number, data: Props, telemetry: ModWorkspaceTelemetrySnapshot, report: string, coordinates: MapCoordinates, tick: number, palette: WorkspacePalette) {
  const canvas = makeCanvas(620, 300);
  drawWidgetCanvas(canvas, widget, telemetry, data.botName, data.botTitle, report, coordinates, false, false, tick, palette);
  const texture = makeTexture(canvas);
  const depth = 0.09;
  const group = new THREE.Group();
  const width = 2.85;
  const height = 1.4;
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.14, height + 0.14, depth),
    new THREE.MeshPhysicalMaterial({ color: palette.light ? "#edf0f7" : palette.contrast ? "#07080a" : "#061825", metalness: palette.light ? 0.18 : 0.74, roughness: palette.light ? 0.42 : 0.2, clearcoat: 1, clearcoatRoughness: 0.12, transparent: false, opacity: 1 }),
  );
  group.add(frame);
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, toneMapped: false, depthWrite: true }),
  );
  plane.position.z = depth / 2 + 0.004;
  group.add(plane);
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(width + 0.3, height + 0.3),
    new THREE.MeshBasicMaterial({ color: widgetAccent(widget, palette), transparent: true, opacity: palette.light ? 0.045 : 0.1, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
  );
  glow.position.z = -depth / 2 - 0.01;
  group.add(glow);
  const angle = (Math.PI * 2 * index) / Math.max(count, 1) - Math.PI / 2;
  const radius = count <= 4 ? 3.25 : 4.05;
  const restPosition = new THREE.Vector3(Math.cos(angle) * radius, 0.34, Math.sin(angle) * radius);
  group.position.copy(restPosition);
  group.rotation.x = -Math.PI / 2;
  group.userData.widgetId = widget.id;
  group.userData.restPosition = restPosition;
  group.userData.popupPosition = new THREE.Vector3(0, 2.45, 0.8);
  group.userData.openProgress = 0;
  group.userData.active = false;
  group.userData.isWidget = true;
  let displayFrame: HTMLIFrameElement | undefined;
  let displayOverlay: HTMLDivElement | undefined;
  let displayOverlayObject: CSS3DObject | undefined;
  let clickMask: THREE.Mesh | undefined;
  if (widget.kind === "custom") {
    displayFrame = document.createElement("iframe");
    displayFrame.setAttribute("sandbox", "");
    displayFrame.setAttribute("referrerpolicy", "no-referrer");
    displayFrame.setAttribute("aria-hidden", "true");
    displayFrame.tabIndex = -1;
    displayFrame.style.cssText = `display:block;width:620px;height:300px;border:0;overflow:hidden;background:${palette.light ? palette.cardTop : palette.cardBottom};background-color:${palette.light ? palette.cardTop : palette.cardBottom};opacity:1;pointer-events:none`;
    const display = new CSS3DObject(displayFrame);
    display.position.set(0, 0, depth / 2 + 0.009);
    display.scale.set(width / 620, height / 300, 1);
    display.visible = true;
    display.userData.widgetId = widget.id;
    group.add(display);
    group.userData.displayObject = display;
    clickMask = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({ color: "#ffffff", colorWrite: false, depthWrite: false, side: THREE.DoubleSide }),
    );
    clickMask.position.set(0, 0, depth / 2 + 0.016);
    clickMask.userData.widgetId = widget.id;
    clickMask.userData.widgetClickMask = true;
    group.add(clickMask);
    group.userData.clickMask = clickMask;
    setCustomWidgetDocument(displayFrame, widget, { background: palette.light ? palette.cardTop : palette.cardBottom, text: palette.text });
  } else {
    displayOverlay = document.createElement("div");
    displayOverlay.setAttribute("aria-hidden", "true");
    displayOverlay.style.cssText = `width:620px;height:300px;pointer-events:none;opacity:1;background-color:${palette.light ? palette.cardTop : palette.cardBottom};background-image:url(\"${canvas.toDataURL()}\");background-size:100% 100%;background-repeat:no-repeat`;
    displayOverlayObject = new CSS3DObject(displayOverlay);
    displayOverlayObject.position.set(0, 0, depth / 2 + 0.009);
    displayOverlayObject.scale.set(width / 620, height / 300, 1);
    displayOverlayObject.visible = false;
    displayOverlayObject.userData.widgetId = widget.id;
    group.add(displayOverlayObject);
    group.userData.displayOverlayObject = displayOverlayObject;
  }
  for (const child of group.children) child.userData.widgetId = widget.id;
  scene.add(group);
  return { widget, canvas, texture, group, frameMesh: frame, faceMesh: plane, glowMesh: glow, displayFrame, displayOverlay, displayOverlayObject, clickMask } satisfies WidgetSurface;
}
