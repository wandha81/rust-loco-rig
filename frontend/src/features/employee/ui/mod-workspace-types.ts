import * as THREE from "three";
import type { CSS3DObject } from "three/examples/jsm/renderers/CSS3DRenderer.js";
import { MOD_WORKSPACE_WORKFLOWS, type ModWorkspaceTelemetrySnapshot, type ModWorkspaceWorkflowId } from "@/features/employee/domain/mod-workspace-format";
import { type ModWorkspaceWidget, type ModWorkspaceWidgetKind, type ModWorkspaceWidgetRenderMode } from "@/features/employee/domain/mod-workspace-widget-plan";
import type { ThemeSettings } from "@/components/layout/theme";

/**
 * Shared types and constants for the MOD workspace holographic table:
 * widget-plan props, scene handles, surfaces, and workflow lookup.
 * Extracted from ModWorkspaceConsole (slice 4ae).
 */
export interface Props {
  botId: number;
  botName: string;
  botTitle: string;
  employeeName: string;
  department: string;
  workspaceLabel: string;
  initialTelemetry: ModWorkspaceTelemetrySnapshot;
}

export const WORKFLOW_BY_ID = new Map(MOD_WORKSPACE_WORKFLOWS.map((workflow) => [workflow.id, workflow]));
export const INITIAL_MAP = { latitude: -6.2088, longitude: 106.8456, label: "Jakarta · illustrative map center" };
export const FLOW_STAGES: Record<ModWorkspaceWorkflowId, string[]> = {
  employee_chat: ["Request", "Policy", "Context", "Assistant", "Reply"],
  chat: ["Message", "Context", "Assistant", "Response"],
  scrum: ["Tasks", "Stand-up", "Summary", "Follow-up"],
  meeting: ["Notes", "Agenda", "Brief", "Summary"],
  sdlc_report: ["Signals", "Context", "Report", "Review"],
  tools: ["Request", "Policy", "Tool", "Validate", "Audit"],
};

export interface SceneActions {
  openWidget: (widgetId: string) => void;
  hoverWidget: (widgetId: string | null) => void;
}
export interface WidgetSurface {
  widget: ModWorkspaceWidget;
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  group: THREE.Group;
  frameMesh: THREE.Mesh;
  faceMesh: THREE.Mesh;
  glowMesh: THREE.Mesh;
  displayFrame?: HTMLIFrameElement;
  displayOverlay?: HTMLDivElement;
  displayOverlayObject?: CSS3DObject;
  clickMask?: THREE.Mesh;
}
export interface WidgetRenderState {
  telemetry: ModWorkspaceTelemetrySnapshot;
  botName: string;
  botTitle: string;
  report: string;
  coordinates: MapCoordinates;
  activeWidgetId: string | null;
  hoveredWidgetId: string | null;
  tick: number;
  palette: WorkspacePalette;
}
export interface SceneHandles {
  widgets: Map<string, WidgetSurface>;
  setActiveWidget: (id: string | null) => void;
  updateWidgets: (state: WidgetRenderState) => void;
  updateTheme: (theme: ThemeSettings) => void;
}
export interface MapCoordinates {
  latitude: number;
  longitude: number;
  label: string;
}
export interface WorkspacePalette {
  hue: number;
  light: boolean;
  contrast: boolean;
  accent: string;
  accentSecondary: string;
  background: string;
  fog: string;
  floor: string;
  tableBase: string;
  tableTop: string;
  grid: string;
  text: string;
  body: string;
  muted: string;
  cardTop: string;
  cardBottom: string;
  node: string;
  nodeBorder: string;
  nodeText: string;
}
