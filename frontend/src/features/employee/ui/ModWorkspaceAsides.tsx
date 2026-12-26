"use client";

import { BrainCircuit, ChevronRight, Globe2, ScanLine, ShieldCheck, Sparkles } from "lucide-react";
import { widgetAccent } from "./mod-workspace-canvas";
import { WORKFLOW_BY_ID } from "./mod-workspace-types";
import type { ModWorkspaceModel } from "./use-mod-workspace";

export function ModWorkspaceLeftAside({ panel }: { panel: ModWorkspaceModel }) {
  const { botName, openWidget, selectedWidgetId, setPlanOpen, telemetry, widgetPlan, workspaceLabel, workspacePalette } = panel;
  return (
  <aside className="pointer-events-auto absolute bottom-24 left-4 top-24 z-10 hidden w-[230px] flex-col gap-2 xl:flex">
    <section className="rounded-2xl border border-cyan-200/15 bg-[#04131e]/78 p-3 shadow-[0_20px_60px_rgba(0,0,0,.34)] backdrop-blur-xl">
      <div className="flex items-center justify-between border-b border-cyan-200/10 px-1 pb-2"><span className="text-[9px] font-bold tracking-[.2em] text-cyan-100/55">WIDGET PLAN</span><button type="button" onClick={() => setPlanOpen(true)} className="text-[9px] text-cyan-100/60 hover:text-cyan-50">EDIT</button></div>
      <div className="mt-2 space-y-1.5">
        {widgetPlan.map((widget, index) => {
          const active = selectedWidgetId === widget.id;
          const workflow = WORKFLOW_BY_ID.get(widget.workflow);
          return <button key={widget.id} type="button" onClick={() => openWidget(widget)} className={`group flex w-full items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition ${active ? "border-cyan-200/35 bg-cyan-300/[.09]" : "border-transparent hover:border-cyan-200/15 hover:bg-white/[.035]"}`}>
            <span className="grid size-7 shrink-0 place-items-center rounded-lg border text-[9px] font-black" style={{ color: widgetAccent(widget, workspacePalette), borderColor: `color-mix(in srgb, ${widgetAccent(widget, workspacePalette)} 55%, transparent)`, background: `color-mix(in srgb, ${widgetAccent(widget, workspacePalette)} 12%, transparent)` }}>{String(index + 1).padStart(2, "0")}</span>
            <span className="min-w-0 flex-1"><span className="block truncate text-[10px] font-bold text-cyan-50">{widget.title}</span><span className="mt-0.5 block text-[9px] text-cyan-100/45">{widget.kind} · {widget.agent === "linked" ? botName : "unassigned"}{widget.kind === "process" ? ` · ${telemetry.workflows.find((entry) => entry.workflow === widget.workflow)?.calls24h ?? 0} calls` : ""}</span></span>
            <ChevronRight size={13} className={active ? "text-cyan-200" : "text-cyan-100/25"} />
          </button>;
        })}
      </div>
    </section>
    <section className="rounded-2xl border border-cyan-200/12 bg-[#04131e]/72 p-3 text-[9px] leading-relaxed text-cyan-100/55 backdrop-blur-xl"><div className="mb-1 flex items-center gap-2 text-cyan-100/75"><ShieldCheck size={12} /> PRIVATE EMPLOYEE SCOPE</div>{workspaceLabel}: only this account&apos;s linked bot telemetry is queried. Prompt/reply bodies and provider credentials are not shown.</section>
  </aside>
  );
}

export function ModWorkspaceRightAside({ panel }: { panel: ModWorkspaceModel }) {
  const { botName, botTitle, department, employeeName, reportBusy, reportError, reportWidgetCount, runOrchestration, selectedTelemetry, selectedWidget, setMapOpen, setReportExpanded, successRate, telemetry } = panel;
  return (
  <aside className="pointer-events-auto absolute bottom-24 right-4 top-24 z-10 hidden w-[min(300px,24vw)] flex-col gap-3 xl:flex">
    <section className="rounded-2xl border border-violet-300/20 bg-[#071323]/82 p-4 shadow-[0_20px_60px_rgba(0,0,0,.38)] backdrop-blur-xl">
      <div className="flex items-center justify-between gap-2"><div className="flex items-center gap-2 text-[9px] font-extrabold tracking-[.15em] text-violet-200"><BrainCircuit size={14} /> AI WIDGET MANAGER</div><span className="rounded-full border border-violet-200/20 px-2 py-0.5 text-[8px] text-violet-100/65">{selectedWidget.agent === "linked" ? "ASSIGNED" : "UNASSIGNED"}</span></div>
      <h2 className="mt-3 font-display text-xl font-bold text-white">{selectedWidget.agent === "linked" ? botName : "No agent assigned"}</h2><p className="mt-1 text-[10px] leading-relaxed text-cyan-100/55">{selectedWidget.agent === "linked" ? `${botTitle || "Employee-linked assistant"} · ${employeeName}${department ? ` · ${department}` : ""}` : "This widget has no managing agent."}</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-cyan-200/10 bg-cyan-200/[.035] p-2.5"><p className="text-[8px] tracking-wider text-cyan-100/45">OBSERVED CALLS</p><p className="mt-1 font-display text-xl font-bold text-cyan-50">{selectedTelemetry?.calls24h ?? telemetry.calls24h}</p></div>
        <div className="rounded-xl border border-emerald-200/10 bg-emerald-200/[.035] p-2.5"><p className="text-[8px] tracking-wider text-emerald-100/45">SUCCESS RATE</p><p className="mt-1 font-display text-xl font-bold text-emerald-100">{successRate === null ? "—" : `${successRate}%`}</p></div>
      </div>
      <div className="mt-3 space-y-2 border-y border-cyan-200/10 py-3 text-[10px]">
        <div className="flex justify-between"><span className="text-cyan-100/45">AVG LATENCY</span><span className="text-cyan-50">{selectedTelemetry?.averageLatencyMs ?? telemetry.averageLatencyMs} ms</span></div>
        <div className="flex justify-between"><span className="text-cyan-100/45">OPEN TASKS</span><span className="text-cyan-50">{telemetry.openTasks}</span></div>
        <div className="flex justify-between"><span className="text-cyan-100/45">PROVIDER TOKENS</span><span className="text-cyan-50">{telemetry.tokenReportedCalls ? telemetry.reportedTokens.toLocaleString() : "—"}</span></div>
        <p className="-mt-1 text-[8px] text-cyan-100/35">Reported in {telemetry.tokenReportedCalls} of {telemetry.calls24h} calls; missing usage is not estimated.</p>
      </div>
      <button type="button" onClick={() => void runOrchestration()} disabled={reportBusy} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-violet-200/30 bg-violet-300/10 px-3 py-2.5 text-[10px] font-extrabold tracking-[.1em] text-violet-50 transition hover:bg-violet-300/[.17] disabled:cursor-wait disabled:opacity-55"><Sparkles size={14} className={reportBusy ? "animate-pulse" : ""} />{reportBusy ? "ANALYZING OBSERVED DATA…" : "GENERATE REPORT"}</button>
      <p className="mt-2 text-[8px] leading-relaxed text-cyan-100/40">Read-only analysis via the linked employee assistant. It cannot dispatch tasks or change workflow state.</p>
      {reportError ? <p role="status" className="mt-2 text-[9px] leading-relaxed text-amber-200">{reportError}</p> : null}
    </section>
    <section className="rounded-2xl border border-emerald-200/15 bg-[#04131e]/78 p-3 backdrop-blur-xl">
      <div className="flex items-center justify-between text-[9px]"><span className="flex items-center gap-2 font-bold tracking-wider text-emerald-100/80"><Globe2 size={13} /> GEO WIDGET · OSM</span><button type="button" onClick={() => setMapOpen(true)} className="rounded-md border border-emerald-200/20 px-2 py-1 text-[8px] text-emerald-100/75 hover:bg-emerald-200/10">OPEN MAP</button></div>
      <p className="mt-2 text-[9px] leading-relaxed text-cyan-100/45">Location is editable and illustrative; current AI telemetry contains no geographic fields.</p>
    </section>
    {reportWidgetCount ? <button type="button" onClick={() => setReportExpanded(true)} className="flex items-center justify-between rounded-xl border border-violet-200/15 bg-[#061520]/75 px-3 py-2 text-[9px] text-violet-100/80 hover:bg-violet-200/[.06]"><span className="flex items-center gap-2"><ScanLine size={13} /> VIEW REPORT CARD</span><ChevronRight size={13} /></button> : null}
  </aside>
  );
}
