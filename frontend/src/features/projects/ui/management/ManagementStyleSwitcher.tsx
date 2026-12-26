"use client";

import { MANAGEMENT_STYLE_LIST } from "@/features/projects";;
import { VISUALISATION_LABEL } from "./management-helpers";
import type { ManagementDashboardModel } from "./use-management-dashboard";

/**
 The management-style tab switcher.
 */
export function ManagementStyleSwitcher({ panel }: { panel: ManagementDashboardModel }) {
  const { style, setStyle, rollups, role } = panel;
  return (
    <>
    {/* Style switcher */}
    <div role="tablist" aria-label="Project management style" className="mt-6 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
      {MANAGEMENT_STYLE_LIST.map((entry) => {
        const rollup = rollups.find((item) => item.style === entry.key);
        const selected = entry.key === style;
        return (
          <button
            key={entry.key}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls="style-panel"
            onClick={() => setStyle(entry.key)}
            className={`group rounded-2xl border p-3 text-left transition-colors ${
              selected ? "border-ink bg-ink text-on-ink" : "border-line bg-surface text-ink hover:border-ink-3"
            }`}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="font-display text-[14px] leading-tight font-bold">{entry.name}</span>
              <span className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${selected ? "bg-white/15" : "bg-paper text-ink-2 ring-1 ring-line ring-inset"}`}>
                {rollup?.count ?? 0}
              </span>
            </span>
            <span className={`mt-1 block text-[11px] leading-snug ${selected ? "text-white/75" : "text-ink-3"}`}>{entry.tagline}</span>
            <span className={`mt-2 flex items-center gap-1.5 text-[10px] font-semibold tracking-wide uppercase ${selected ? "text-mint-200" : "text-ink-3"}`}>
              {VISUALISATION_LABEL[entry.visualization]}
            </span>
          </button>
        );
      })}
    </div>
    </>
  );
}
