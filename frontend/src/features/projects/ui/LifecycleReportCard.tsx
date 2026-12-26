"use client";

import { useState } from "react";
import { FileText, ShieldCheck } from "lucide-react";
import { LocalTime } from "@/components/ui";
import { type ProjectPhaseDTO, type ReportKind } from "../domain/project-dto";

/**
 One phase report card with its generate/download actions.
 */
export function ReportCard({ kind, phase }: { kind: ReportKind; phase: ProjectPhaseDTO }) {
  const [open, setOpen] = useState(false);
  const versions = phase.reports.filter((report) => report.kind === kind);
  const latest = versions[0];
  if (!latest) {
    return (
      <div className="rounded-xl border border-dashed border-line-2 p-3 text-[13px] leading-relaxed text-ink-2">
        No {kind} on file for {phase.name.toLowerCase()} yet. Generate one to record the decision and the evidence.
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-line bg-paper p-3">
      <div className="flex items-start gap-2">
        {kind === "review" ? (
          <ShieldCheck size={15} className="mt-0.5 shrink-0 text-lake-800" aria-hidden="true" />
        ) : (
          <FileText size={15} className="mt-0.5 shrink-0 text-mint-800" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-semibold tracking-wide text-ink-3 uppercase">{kind}</p>
          <p className="mt-1 text-[13px] leading-relaxed font-medium">{latest.summary}</p>
          {open && <p className="mt-2 text-[13px] leading-relaxed whitespace-pre-line text-ink-2">{latest.body}</p>}
          <p className="mt-1.5 text-[11px] text-ink-3">
            {latest.source === "model" ? `Written by ${latest.sourceLabel}` : "Written by the local assistant from workspace records"}
            {" · "}
            <LocalTime iso={latest.createdAt} mode="datetime" />
            {versions.length > 1 ? ` · ${versions.length - 1} earlier version${versions.length === 2 ? "" : "s"} on file` : ""}
          </p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm shrink-0" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          {open ? "Less" : "Read"}
        </button>
      </div>
    </div>
  );
}
