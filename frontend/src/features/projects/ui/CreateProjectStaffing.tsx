"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { MANAGEMENT_STYLE_LIST } from "@/features/projects";
import { type ManagementStyleKey } from "@/shared/management-style";;
import type { CreateProjectFormModel } from "./use-create-project-form";

/**
 The staffing panel: lead and member pickers.
 */
export function CreateProjectStaffing({ panel }: { panel: CreateProjectFormModel }) {
  const { busy, form, style, set } = panel;
  return (
  <div className="rounded-xl border border-line bg-paper p-3">
    <label>
      <span className="mb-1 block text-[12px] font-medium text-ink-2">Project management style</span>
      <select
        className="field"
        value={form.managementStyle}
        disabled={busy}
        onChange={(event) => set("managementStyle", event.target.value as ManagementStyleKey)}
      >
        {MANAGEMENT_STYLE_LIST.map((entry) => (
          <option key={entry.key} value={entry.key}>
            {entry.name}
          </option>
        ))}
      </select>
    </label>
    <p className="mt-2 text-[12px] leading-relaxed text-ink-2">
      {style.tagline}. The delivery style is fixed on the project once it is created.
    </p>
    <p className="mt-1 text-[11px] leading-relaxed text-ink-3">
      {style.stages.length} stages, {style.stages.length} gates · {style.cadence}. Example: {style.example.name} —{" "}
      {style.example.summary}
    </p>
    <ol className="mt-2 flex flex-wrap gap-1.5" aria-label={`${style.name} stages`}>
      {style.stages.map((stage, index) => (
        <li key={stage.name}>
          <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-1 text-[11px] font-semibold text-ink-2 ring-1 ring-line ring-inset">
            <span className="font-mono text-[10px] text-ink-3">{index + 1}</span>
            {stage.name}
          </span>
        </li>
      ))}
    </ol>
    <p className="mt-2 text-[11px] text-ink-3">
      The seven SDLC phases stay the same in every style — see the{" "}
      <Link href="/management" className="inline-flex items-center gap-0.5 font-semibold text-mint-800 underline-offset-2 hover:underline">
        management dashboard <ArrowUpRight size={11} aria-hidden="true" />
      </Link>{" "}
      to compare them.
    </p>
  </div>
  );
}
