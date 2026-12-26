"use client";

import { Layers3, MapPinned, RefreshCw, Sparkles } from "lucide-react";
import { widgetAccent } from "./mod-workspace-canvas";
import type { ModWorkspaceModel } from "./use-mod-workspace";

export function ModWorkspaceBottomBar({ panel }: { panel: ModWorkspaceModel }) {
  const { activeWidgetId, botName, refreshNow, refreshing, reportBusy, runOrchestration, selectedTelemetry, selectedWidget, selectedWorkflow, setActiveWidget, setMapOpen, setPlanOpen, workspacePalette } = panel;
  return (
  <div className="pointer-events-auto absolute bottom-4 left-1/2 z-10 flex w-[min(760px,calc(100vw-1.25rem))] -translate-x-1/2 items-center justify-between gap-2 rounded-2xl border border-cyan-200/15 bg-[#04131e]/85 px-3 py-2.5 shadow-[0_20px_60px_rgba(0,0,0,.42)] backdrop-blur-xl sm:gap-3 sm:px-4 sm:py-3">
    <div className="min-w-0"><div className="flex items-center gap-2"><span className="size-1.5 shrink-0 animate-pulse rounded-full" style={{ background: widgetAccent(selectedWidget, workspacePalette), boxShadow: `0 0 9px ${widgetAccent(selectedWidget, workspacePalette)}` }} /><p className="truncate text-[9px] font-extrabold tracking-[.1em] text-white sm:text-[10px] sm:tracking-[.14em]">{selectedWidget.title.toUpperCase()}</p><span className="hidden rounded border border-cyan-100/15 px-1.5 py-0.5 text-[8px] text-cyan-100/50 md:inline">{activeWidgetId ? "RAISED · CLICK TO LOWER" : "FLAT · CLICK TO RAISE"}</span></div><p className="mt-1 truncate text-[8px] text-cyan-100/50 sm:text-[9px]">{selectedWorkflow.label} · {selectedWidget.agent === "linked" ? botName : "unassigned"} · {selectedTelemetry?.calls24h ?? 0} calls / 24h</p></div>
    <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
      {activeWidgetId ? <button type="button" onClick={() => setActiveWidget(null)} className="rounded-lg border border-cyan-200/15 px-2 py-2 text-[8px] text-cyan-100/75 hover:bg-cyan-200/10 sm:text-[9px]">LOWER</button> : null}
      <button type="button" onClick={() => void refreshNow()} disabled={refreshing} aria-label="Refresh telemetry" className="grid size-8 place-items-center rounded-lg border border-cyan-200/15 text-cyan-100/75 hover:bg-cyan-200/10 disabled:opacity-50 sm:size-9"><RefreshCw size={14} className={refreshing ? "animate-spin" : ""} /></button>
      <button type="button" onClick={() => setMapOpen(true)} className="grid size-8 place-items-center rounded-lg border border-emerald-200/20 text-emerald-100/85 hover:bg-emerald-200/10 sm:size-9" aria-label="Open OpenStreetMap widget"><MapPinned size={15} /></button>
      <button type="button" onClick={() => setPlanOpen(true)} className="grid size-8 place-items-center rounded-lg border border-violet-200/25 text-violet-100/85 hover:bg-violet-200/10 sm:size-9" aria-label="Edit 3D widget plan"><Layers3 size={15} /></button>
      <button type="button" onClick={() => void runOrchestration()} disabled={reportBusy} className="grid size-8 place-items-center rounded-lg border border-violet-200/25 text-violet-100/85 hover:bg-violet-200/10 disabled:opacity-50 sm:size-9" aria-label="Generate orchestrator report"><Sparkles size={15} className={reportBusy ? "animate-pulse" : ""} /></button>
      <span className="hidden text-right text-[8px] text-cyan-100/40 lg:block">DRAG TO ORBIT<br />SCROLL TO ZOOM</span>
    </div>
  </div>
  );
}
