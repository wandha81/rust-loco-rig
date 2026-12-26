"use client";

import { Progress } from "@/components/ui";
import { MANAGEMENT_STYLE_LIST } from "@/features/projects";;
import { VISUALISATION_LABEL, VISUALISATION_ICON } from "./management-helpers";
import type { ManagementDashboardModel } from "./use-management-dashboard";

/**
 The five-styles side-by-side comparison section.
 */
export function ManagementStyleCompare({ panel }: { panel: ManagementDashboardModel }) {
  const { style, setStyle, rollups, example } = panel;
  return (
    <>
    {/* The five styles side by side. */}
    <section className="card mt-6 overflow-hidden" aria-labelledby="style-compare">
      <div className="p-4 sm:p-5">
        <h2 id="style-compare" className="font-display text-lg font-bold">
          The five styles at a glance
        </h2>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
          Same seven SDLC phases, different control model. The example column is what management would open for each style.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-t border-line text-left text-[12px]">
          <thead>
            <tr className="bg-paper text-[11px] tracking-wide uppercase text-ink-3">
              <th scope="col" className="px-4 py-2 font-semibold">Style</th>
              <th scope="col" className="px-4 py-2 font-semibold">Visualisation</th>
              <th scope="col" className="px-4 py-2 font-semibold">Best for</th>
              <th scope="col" className="px-4 py-2 font-semibold">Example</th>
              <th scope="col" className="px-4 py-2 text-right font-semibold">Projects</th>
              <th scope="col" className="px-4 py-2 text-right font-semibold">Progress</th>
              <th scope="col" className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {MANAGEMENT_STYLE_LIST.map((entry) => {
              const rollup = rollups.find((item) => item.style === entry.key);
              const Icon = VISUALISATION_ICON[entry.visualization];
              return (
                <tr key={entry.key} className={`border-t border-line ${entry.key === style ? "bg-mint-50/60" : ""}`}>
                  <th scope="row" className="px-4 py-2.5 font-semibold whitespace-nowrap">{entry.name}</th>
                  <td className="px-4 py-2.5 text-ink-2">
                    <span className="inline-flex items-center gap-1.5">
                      <Icon size={13} className="text-ink-3" aria-hidden="true" />
                      {VISUALISATION_LABEL[entry.visualization]}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-ink-2">{entry.optimizes}</td>
                  <td className="px-4 py-2.5 text-ink-2">{entry.example.name}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">{rollup?.count ?? 0}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">{rollup?.averageProgress ?? 0}%</td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-pressed={entry.key === style}
                      onClick={() => {
                        setStyle(entry.key);
                        document.getElementById("style-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                    >
                      {entry.key === style ? "Showing" : "Show"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
    </>
  );
}
