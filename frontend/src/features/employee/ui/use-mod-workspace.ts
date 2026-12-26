"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MOD_WORKSPACE_WORKFLOWS, type ModWorkspaceTelemetrySnapshot } from "@/features/employee/domain/mod-workspace-format";
import { createDefaultModWorkspacePlan, MAX_MOD_WORKSPACE_WIDGETS, parseModWorkspacePlan, type ModWorkspaceWidget } from "@/features/employee/domain/mod-workspace-widget-plan";
import { DEFAULT_THEME, readTheme, type ThemeSettings } from "@/components/layout/theme";
import { getWorkspacePalette } from "./mod-workspace-canvas";
import { createScene } from "./mod-workspace-scene";
import { INITIAL_MAP, WORKFLOW_BY_ID, type MapCoordinates, type Props, type SceneActions, type SceneHandles } from "./mod-workspace-types";

export type ModWorkspaceModel = ReturnType<typeof useModWorkspace>;

/**
 * ModWorkspaceConsole state and effects: widget plan persistence,
 * theme sync, scene lifecycle, telemetry polling, the orchestrator
 * report, and map coordinates. Extracted verbatim (slice 4ae);
 * sections destructure this model.
 */
export function useModWorkspace({ botId, botName, botTitle, employeeName, department, workspaceLabel, initialTelemetry }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handlesRef = useRef<SceneHandles | null>(null);
  const actionsRef = useRef<SceneActions>({ openWidget: () => {}, hoverWidget: () => {} });
  const activeWidgetIdRef = useRef<string | null>(null);
  const sceneCleanupRef = useRef<(() => void) | null>(null);
  const reportSessionRef = useRef<string | null>(null);
  const [telemetry, setTelemetry] = useState(initialTelemetry);
  const [workspaceTheme, setWorkspaceTheme] = useState<ThemeSettings>(DEFAULT_THEME);
  const themeRef = useRef<ThemeSettings>(DEFAULT_THEME);
  const workspacePalette = useMemo(() => getWorkspacePalette(workspaceTheme), [workspaceTheme]);
  const [widgetPlan, setWidgetPlan] = useState<ModWorkspaceWidget[]>(createDefaultModWorkspacePlan);
  const [planReady, setPlanReady] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [selectedWidgetId, setSelectedWidgetId] = useState("widget-employee_chat");
  const [activeWidgetId, setActiveWidgetId] = useState<string | null>(null);
  const [hoveredWidgetId, setHoveredWidgetId] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [reportExpanded, setReportExpanded] = useState(false);
  const [report, setReport] = useState("");
  const [reportSource, setReportSource] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState("");
  const [mapCoordinates, setMapCoordinates] = useState<MapCoordinates>(INITIAL_MAP);
  const [mapDraft, setMapDraft] = useState({ latitude: String(INITIAL_MAP.latitude), longitude: String(INITIAL_MAP.longitude) });
  const [mapCoordsError, setMapCoordsError] = useState("");
  const selectedWidget = widgetPlan.find((widget) => widget.id === selectedWidgetId) ?? widgetPlan[0];
  const selectedWorkflow = WORKFLOW_BY_ID.get(selectedWidget.workflow) ?? MOD_WORKSPACE_WORKFLOWS[0];
  const selectedTelemetry = telemetry.workflows.find((workflow) => workflow.workflow === selectedWidget.workflow);
  const storageKey = `mod-workspace-widget-plan-v1-${botId}`;
  const mapBox = `${mapCoordinates.longitude - 0.06},${mapCoordinates.latitude - 0.04},${mapCoordinates.longitude + 0.06},${mapCoordinates.latitude + 0.04}`;
  const mapUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(mapBox)}&layer=mapnik&marker=${mapCoordinates.latitude},${mapCoordinates.longitude}`;
  const successRate = telemetry.calls24h ? Math.round(telemetry.successes / telemetry.calls24h * 100) : null;
  const reportWidgetCount = widgetPlan.filter((widget) => widget.kind === "report").length;

  const setActiveWidget = useCallback((id: string | null) => {
    activeWidgetIdRef.current = id;
    handlesRef.current?.setActiveWidget(id);
    setActiveWidgetId(id);
  }, []);
  const toggleActiveWidget = useCallback((id: string) => {
    setActiveWidget(activeWidgetIdRef.current === id ? null : id);
  }, [setActiveWidget]);

  useEffect(() => {
    const syncTheme = (event?: Event) => {
      const next = event instanceof CustomEvent ? event.detail as ThemeSettings : readTheme();
      themeRef.current = next;
      setWorkspaceTheme(next);
      handlesRef.current?.updateTheme(next);
    };
    syncTheme();
    const themeObserver = new MutationObserver(() => syncTheme());
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "style"] });
    window.addEventListener("rimora-theme", syncTheme);
    window.addEventListener("storage", syncTheme);
    return () => {
      themeObserver.disconnect();
      window.removeEventListener("rimora-theme", syncTheme);
      window.removeEventListener("storage", syncTheme);
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const stored = localStorage.getItem(storageKey);
        if (stored) {
          const parsed = parseModWorkspacePlan(JSON.parse(stored) as unknown);
          if (parsed) {
            setWidgetPlan(parsed);
            setSelectedWidgetId(parsed[0].id);
          }
        }
      } catch {
        // Ignore malformed or unavailable browser storage and use the safe default plan.
      }
      setPlanReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [storageKey]);

  useEffect(() => {
    if (!planReady) return;
    try { localStorage.setItem(storageKey, JSON.stringify(widgetPlan)); }
    catch { /* The current plan remains usable until the page is closed. */ }
  }, [planReady, storageKey, widgetPlan]);

  useEffect(() => {
    actionsRef.current = {
      openWidget: (id) => {
        const widget = widgetPlan.find((entry) => entry.id === id);
        if (!widget) return;
        setSelectedWidgetId(id);
        toggleActiveWidget(id);
      },
      hoverWidget: setHoveredWidgetId,
    };
  }, [widgetPlan, toggleActiveWidget]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      sceneCleanupRef.current?.();
      sceneCleanupRef.current = null;
      const host = hostRef.current;
      if (!host) return;
      try {
        sceneCleanupRef.current = createScene(host, { botId, botName, botTitle, employeeName, department, workspaceLabel, initialTelemetry }, widgetPlan, telemetry, report, mapCoordinates, themeRef.current, actionsRef, handlesRef);
        handlesRef.current?.setActiveWidget(activeWidgetIdRef.current);
      } catch (error) {
        console.error("MOD workspace holographic table could not start", error);
        setWebglFailed(true);
      }
    }, 180);
    return () => window.clearTimeout(timer);
    // Rebuild after edits settle; telemetry is painted into existing textures below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widgetPlan]);

  useEffect(() => () => { sceneCleanupRef.current?.(); }, []);

  useEffect(() => {
    handlesRef.current?.updateWidgets({ telemetry, botName, botTitle, report, coordinates: mapCoordinates, activeWidgetId, hoveredWidgetId, tick, palette: workspacePalette });
  }, [widgetPlan, telemetry, botName, botTitle, report, mapCoordinates, activeWidgetId, hoveredWidgetId, tick, workspacePalette]);

  useEffect(() => {
    const timer = window.setInterval(() => setTick((value) => value + 1), 1100);
    const refreshTimer = window.setInterval(async () => {
      setRefreshing(true);
      try {
        const response = await fetch("/api/employee/mod-workspace/telemetry", { credentials: "same-origin", cache: "no-store" });
        if (response.ok) {
          const body = await response.json() as { telemetry?: ModWorkspaceTelemetrySnapshot };
          if (body.telemetry) setTelemetry(body.telemetry);
        }
      } catch {
        // Keep the last authorized server snapshot visible through transient network errors.
      } finally { setRefreshing(false); }
    }, 20_000);
    return () => { window.clearInterval(timer); window.clearInterval(refreshTimer); };
  }, []);

  useEffect(() => {
    if (!mapOpen && !reportExpanded && !planOpen && !activeWidgetId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMapOpen(false); setReportExpanded(false); setPlanOpen(false); setActiveWidget(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mapOpen, reportExpanded, planOpen, activeWidgetId, setActiveWidget]);

  const refreshNow = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await fetch("/api/employee/mod-workspace/telemetry", { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) throw new Error("Telemetry refresh failed.");
      const body = await response.json() as { telemetry?: ModWorkspaceTelemetrySnapshot };
      if (body.telemetry) setTelemetry(body.telemetry);
    } catch {
      setReportError("Could not refresh telemetry; showing the most recent server snapshot.");
      window.setTimeout(() => setReportError(""), 3500);
    } finally { setRefreshing(false); }
  }, []);

  function updateWidget(id: string, changes: Partial<Omit<ModWorkspaceWidget, "id">>) {
    setWidgetPlan((current) => current.map((widget) => widget.id === id ? { ...widget, ...changes } : widget));
  }

  function addWidget() {
    if (widgetPlan.length >= MAX_MOD_WORKSPACE_WIDGETS) return;
    const id = `widget-${crypto.randomUUID()}`;
    const item: ModWorkspaceWidget = { id, kind: "process", renderMode: "plain", workflow: "employee_chat", title: `Process ${widgetPlan.length + 1}`, content: "Recorded process telemetry · edit this note.", agent: "linked" };
    setWidgetPlan((current) => [...current, item]);
    setSelectedWidgetId(id);
  }

  function removeWidget(id: string) {
    if (widgetPlan.length <= 1) return;
    const next = widgetPlan.filter((widget) => widget.id !== id);
    setWidgetPlan(next);
    if (selectedWidgetId === id) setSelectedWidgetId(next[0].id);
    if (activeWidgetId === id) setActiveWidget(null);
  }

  function resetPlan() {
    const plan = createDefaultModWorkspacePlan();
    setWidgetPlan(plan);
    setSelectedWidgetId(plan[0].id);
    setActiveWidget(null);
  }

  async function runOrchestration() {
    if (reportBusy) return;
    setReportBusy(true);
    setReportError("");
    setReportExpanded(true);
    const sessionId = reportSessionRef.current ?? `emp-${crypto.randomUUID()}`;
    reportSessionRef.current = sessionId;
    const compact = telemetry.workflows.map((workflow) => ({
      workflow: WORKFLOW_BY_ID.get(workflow.workflow)?.label ?? workflow.workflow,
      calls24h: workflow.calls24h,
      callsLastHour: workflow.callsLastHour,
      successes: workflow.successes,
      failures: workflow.failures,
      averageLatencyMs: workflow.averageLatencyMs,
      providerReportedTokens: workflow.reportedTokens,
      state: workflow.state,
    }));
    const configuredWidgets = widgetPlan.map(({ kind, workflow, title, content, agent }) => ({
      kind, workflow: WORKFLOW_BY_ID.get(workflow)?.label ?? workflow, title, content, manager: agent === "linked" ? botName : "unassigned",
    }));
    const prompt = `Create a concise read-only operations report for this employee's MOD workspace. Use only the supplied observed telemetry and widget plan. State clearly when a workflow has no recorded runs; do not infer trends from aggregates, invent causes, or claim you changed anything. Summarize total calls, failures, latency hotspots, open-task count, and up to three recommendations.\nOBSERVED WINDOW: 24 hours; snapshot at ${telemetry.generatedAt}; truncated=${telemetry.truncated}.\nWORKFLOWS: ${JSON.stringify(compact)}\nWIDGET PLAN: ${JSON.stringify(configuredWidgets)}\nOPEN TASK COUNT: ${telemetry.openTasks}.`;
    try {
      const response = await fetch("/api/employee/chat", {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionId, message: prompt }),
      });
      const body = await response.json() as { messages?: { role: string; content: string; source: string; sourceLabel: string }[]; notice?: string; error?: string };
      if (!response.ok) throw new Error(body.error || "The orchestrator could not prepare a report.");
      const answer = body.messages?.findLast((message) => message.role === "assistant");
      if (!answer?.content) throw new Error("The assistant returned an empty report.");
      setReport(answer.content);
      setReportSource(answer.source === "model" ? answer.sourceLabel || botName : "Local workspace fallback");
      if (body.notice) setReportError(body.notice);
    } catch (error) {
      setReportError(error instanceof Error ? error.message : "The orchestrator could not prepare a report.");
    } finally { setReportBusy(false); }
  }

  function applyMapCoordinates() {
    const latitude = Number(mapDraft.latitude);
    const longitude = Number(mapDraft.longitude);
    if (!Number.isFinite(latitude) || latitude < -85 || latitude > 85 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      setMapCoordsError("Enter a valid latitude (−85 to 85) and longitude (−180 to 180).");
      return;
    }
    setMapCoordsError("");
    setMapCoordinates({ latitude, longitude, label: "User-entered coordinates · OSM" });
  }

  const openWidget = (widget: ModWorkspaceWidget) => {
    setSelectedWidgetId(widget.id);
    toggleActiveWidget(widget.id);
    setPlanOpen(false);
  };

  return {
    activeWidgetId, addWidget, applyMapCoordinates, botId, botName, botTitle, department,
    employeeName, hostRef, mapCoordsError, mapCoordinates, mapDraft, mapOpen, mapUrl,
    openWidget, planOpen, refreshNow, refreshing, removeWidget, report, reportBusy, reportError,
    reportExpanded, reportSource, reportWidgetCount, resetPlan, runOrchestration,
    selectedTelemetry, selectedWidget, selectedWidgetId, selectedWorkflow, setActiveWidget, setMapCoordsError,
    setMapCoordinates, setMapDraft, setMapOpen, setPlanOpen, setReport, setReportExpanded,
    setSelectedWidgetId, setTelemetry, setTick, setWebglFailed, successRate, telemetry,
    toggleActiveWidget, updateWidget, webglFailed, widgetPlan, workspaceLabel, workspacePalette,
  };
}
