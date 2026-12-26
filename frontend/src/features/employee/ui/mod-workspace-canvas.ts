import { displayErrorDocument, isSafeModWorkspaceUrl, restrictedModWorkspaceDocument, sanitizeModWorkspaceMarkup } from "@/features/employee/domain/mod-workspace-display";
import { renderMermaidSvg } from "@/features/visual-guide/ui/mermaid-client";
import { colorHue, type ThemeSettings } from "@/components/layout/theme";
import * as THREE from "three";
import { FLOW_STAGES } from "./mod-workspace-types";
import type { WorkspacePalette } from "./mod-workspace-types";
import { type ModWorkspaceWidget, type ModWorkspaceWidgetKind, type ModWorkspaceWidgetRenderMode } from "@/features/employee/domain/mod-workspace-widget-plan";
import type { ModWorkspaceWorkflowId } from "@/features/employee/domain/mod-workspace-format";

/**
 * Canvas painting for the MOD workspace table: theme palettes, text
 * helpers, widget-card drawing, and custom-widget documents.
 * Extracted verbatim from ModWorkspaceConsole (slice 4ae).
 */
export function getWorkspacePalette(settings: ThemeSettings): WorkspacePalette {
  const hue = settings.theme === "custom" ? colorHue(settings.customColor) : settings.theme === "contrast" ? settings.randomHue : 260;
  const light = settings.theme === "light" || settings.theme === "custom";
  const contrast = settings.theme === "contrast";
  const accent = `hsl(${hue} ${contrast ? 100 : 82}% ${light ? 38 : contrast ? 65 : 74}%)`;
  const secondaryHue = (hue + 72) % 360;
  const accentSecondary = `hsl(${secondaryHue} ${contrast ? 100 : 82}% ${light ? 40 : contrast ? 70 : 76}%)`;
  return {
    hue, light, contrast, accent, accentSecondary,
    background: `hsl(${hue} ${light ? 35 : 25}% ${light ? 92 : 16}%)`,
    fog: `hsl(${hue} ${light ? 35 : 25}% ${light ? 92 : 16}%)`,
    floor: `hsl(${hue} ${light ? 25 : 20}% ${light ? 85 : 22}%)`,
    tableBase: `hsl(${hue} ${light ? 24 : 24}% ${light ? 72 : 19}%)`,
    tableTop: `hsl(${hue} ${light ? 28 : 26}% ${light ? 83 : 24}%)`,
    grid: contrast ? "rgba(255,255,255,.22)" : light ? `hsla(${hue} 78% 35% / .20)` : `hsla(${hue} 90% 78% / .2)`,
    text: light ? "#172033" : "#f6f7ff",
    body: light ? "#29364d" : "#dbe5f5",
    muted: light ? "#4b5b74" : "#bdc9da",
    cardTop: contrast ? "#090a0e" : light ? "#ffffff" : `hsl(${hue} 43% 15%)`,
    cardBottom: contrast ? "#030407" : light ? `hsl(${hue} 36% 95%)` : `hsl(${hue} 40% 9%)`,
    node: light ? "rgba(255,255,255,.96)" : contrast ? "rgba(0,0,0,.98)" : "rgba(8,13,27,.97)",
    nodeBorder: contrast ? "rgba(255,255,255,.8)" : `${accent}`,
    nodeText: light ? "#1b2940" : "#f5f7ff",
  };
}

export function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

export function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, size: number, color: string, weight = 500, align: CanvasTextAlign = "left", maxWidth = 560) {
  ctx.font = `${weight} ${size}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(value, x, y, maxWidth);
}

export function wrappedText(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, maxWidth: number, lineHeight: number, maxLines: number, size: number, color: string, weight = 600) {
  ctx.font = `${weight} ${size}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillStyle = color;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const words = value.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  let truncated = false;
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(candidate).width > maxWidth) {
      lines.push(line);
      if (lines.length >= maxLines) { truncated = true; break; }
      line = word;
    } else line = candidate;
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (truncated && lines.length) {
    let last = lines.length - 1;
    let end = lines[last].trimEnd();
    while (end && ctx.measureText(`${end}…`).width > maxWidth) end = end.slice(0, -1);
    lines[last] = `${end}…`;
  }
  lines.forEach((item, index) => ctx.fillText(item, x, y + index * lineHeight, maxWidth));
}

export function makeCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** Every WebGL texture is sourced from a same-origin canvas drawn with Canvas2D only. */
export function makeTexture(canvas: HTMLCanvasElement) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

export function widgetAccent(widget: ModWorkspaceWidget, palette: WorkspacePalette): string {
  const hue = (palette.hue + (widget.kind === "map" ? 150 : widget.kind === "report" ? 70 : widget.kind === "agent" ? 35 : 0)) % 360;
  const saturation = palette.contrast ? 100 : 78;
  const lightness = palette.light ? 38 : palette.contrast ? 66 : 72;
  return `hsl(${hue} ${saturation}% ${lightness}%)`;
}

export function drawProcessFlow(ctx: CanvasRenderingContext2D, workflowId: ModWorkspaceWorkflowId, y: number, accent: string, active: boolean, palette: WorkspacePalette) {
  const stages = FLOW_STAGES[workflowId];
  const nodeWidth = stages.length > 4 ? 88 : 102;
  const gap = stages.length > 4 ? 23 : 17;
  const totalWidth = stages.length * nodeWidth + (stages.length - 1) * gap;
  const startX = (620 - totalWidth) / 2;
  const nodeHeight = active ? 42 : 35;
  ctx.lineWidth = 2;
  stages.forEach((stage, index) => {
    const x = startX + index * (nodeWidth + gap);
    if (index > 0) {
      const arrowStart = x - gap + 2;
      const arrowEnd = x - 3;
      ctx.strokeStyle = accent;
      ctx.beginPath(); ctx.moveTo(arrowStart, y + nodeHeight / 2); ctx.lineTo(arrowEnd, y + nodeHeight / 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(arrowEnd - 6, y + nodeHeight / 2 - 5); ctx.lineTo(arrowEnd, y + nodeHeight / 2); ctx.lineTo(arrowEnd - 6, y + nodeHeight / 2 + 5); ctx.stroke();
    }
      ctx.fillStyle = palette.node;
      ctx.strokeStyle = palette.nodeBorder;
      ctx.lineWidth = 1.5;
      roundedRect(ctx, x, y, nodeWidth, nodeHeight, 8);
      ctx.fill(); ctx.stroke();
      text(ctx, stage, x + nodeWidth / 2, y + nodeHeight / 2 + 5, active ? 15 : 13, palette.nodeText, 750, "center", nodeWidth - 8);
  });
}

let mermaidSequence = 0;

export function setCustomWidgetDocument(frame: HTMLIFrameElement, widget: ModWorkspaceWidget, displayTheme?: { background: string; text: string }) {
  frame.title = `${widget.title} widget display`;
  if (widget.renderMode === "url") {
    frame.removeAttribute("srcdoc");
    if (isSafeModWorkspaceUrl(widget.content)) frame.src = widget.content;
    else frame.srcdoc = displayErrorDocument("Enter a valid absolute HTTP(S) URL in the widget plan.", displayTheme);
    return;
  }
  frame.removeAttribute("src");
  if (widget.renderMode === "html") {
    frame.srcdoc = restrictedModWorkspaceDocument(sanitizeModWorkspaceMarkup(widget.content), displayTheme);
    return;
  }
  if (widget.renderMode === "svg") {
    const parsed = new DOMParser().parseFromString(widget.content, "image/svg+xml");
    const root = parsed.documentElement;
    if (parsed.querySelector("parsererror") || root.localName.toLowerCase() !== "svg") {
      frame.srcdoc = displayErrorDocument("Invalid SVG. Paste a complete SVG document and try again.", displayTheme);
      return;
    }
    root.setAttribute("width", "100%");
    root.setAttribute("height", "100%");
    root.setAttribute("preserveAspectRatio", "xMidYMid meet");
    frame.srcdoc = restrictedModWorkspaceDocument(`<div style="height:calc(100vh - 24px);display:grid;place-items:center">${sanitizeModWorkspaceMarkup(new XMLSerializer().serializeToString(root))}</div>`, displayTheme);
    return;
  }
  if (widget.renderMode === "mermaid") {
    frame.dataset.renderSource = widget.content;
    const renderToken = String(Number(frame.dataset.renderToken ?? "0") + 1);
    frame.dataset.renderToken = renderToken;
    frame.srcdoc = restrictedModWorkspaceDocument("<p style='padding:1rem;text-align:center'>Rendering Mermaid diagram…</p>", displayTheme);
    const source = widget.content;
    void (async () => {
      try {
        const renderedSvg = await renderMermaidSvg(`mod-workspace-diagram-${++mermaidSequence}`, source, "workspace-dark");
        if (!frame.isConnected || frame.dataset.renderSource !== source || frame.dataset.renderToken !== renderToken) return;
        const parsed = new DOMParser().parseFromString(renderedSvg, "image/svg+xml");
        const svg = parsed.documentElement;
        if (parsed.querySelector("parsererror") || svg.localName.toLowerCase() !== "svg") throw new Error("Invalid generated SVG");
        const viewBox = svg.getAttribute("viewBox");
        if (!viewBox) {
          const width = Number.parseFloat(svg.getAttribute("width") ?? "");
          const height = Number.parseFloat(svg.getAttribute("height") ?? "");
          if (!(width > 0 && height > 0)) throw new Error("Missing diagram dimensions");
          svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
        }
        svg.removeAttribute("style");
        svg.setAttribute("width", "100%");
        svg.setAttribute("height", "100%");
        svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
        frame.srcdoc = restrictedModWorkspaceDocument(`<div class="mermaid-host">${sanitizeModWorkspaceMarkup(new XMLSerializer().serializeToString(svg))}</div>`, displayTheme);
      } catch {
        if (frame.isConnected) frame.srcdoc = displayErrorDocument("Diagram syntax could not be rendered. Check the Mermaid source and try again.", displayTheme);
      }
    })();
  }
}
