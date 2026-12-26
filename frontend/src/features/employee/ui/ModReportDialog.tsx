"use client";

import { CircleHelp, X } from "lucide-react";
import type { ModWorkspaceModel } from "./use-mod-workspace";

export function ModReportDialog({ panel }: { panel: ModWorkspaceModel }) {
  const { botName, report, reportBusy, reportExpanded, reportSource, setReportExpanded, telemetry } = panel;
  return (
    <>
  {reportExpanded ? <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#01070d]/78 p-4 backdrop-blur-md" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setReportExpanded(false); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="orchestrator-report-title" className="relative w-full max-w-2xl overflow-hidden rounded-2xl border border-violet-200/25 bg-[#061321]/95 p-5 shadow-[0_0_70px_rgba(151,123,255,.15)]">
      <div className="pointer-events-none absolute inset-0 opacity-[.08]" style={{ backgroundImage: "linear-gradient(rgba(157,137,255,.35) 1px, transparent 1px)", backgroundSize: "100% 6px" }} />
      <div className="relative flex items-start justify-between gap-4"><div><p className="text-[9px] font-bold tracking-[.2em] text-violet-200/65">HOLOGRAPHIC REPORT CARD · READ ONLY</p><h2 id="orchestrator-report-title" className="mt-1 font-display text-2xl font-bold text-white">Orchestrator analysis</h2><p className="mt-1 text-[10px] text-cyan-100/50">{reportSource || botName} · telemetry window 24h · {new Date(telemetry.generatedAt).toLocaleString()}</p></div><button type="button" onClick={() => setReportExpanded(false)} className="grid size-9 place-items-center rounded-lg border border-violet-200/20 text-violet-100/70 hover:bg-violet-200/10" aria-label="Close report"><X size={16} /></button></div>
      <div className="relative mt-4 max-h-[55dvh] overflow-auto whitespace-pre-wrap rounded-xl border border-violet-200/15 bg-[#030b14]/75 p-4 text-[12px] leading-relaxed text-cyan-50">{reportBusy ? "The linked assistant is reviewing the measured 24-hour telemetry snapshot…" : report || "No report has been generated yet. Run the orchestrator to request a read-only analysis of observed telemetry and your widget plan."}</div>
      <p className="relative mt-3 flex items-start gap-2 text-[9px] leading-relaxed text-cyan-100/45"><CircleHelp size={12} className="mt-0.5 shrink-0" />The assistant can fall back to a local workspace answer if no provider is configured. This page does not execute actions.</p>
    </section>
  </div> : null}
    </>
  );
}
