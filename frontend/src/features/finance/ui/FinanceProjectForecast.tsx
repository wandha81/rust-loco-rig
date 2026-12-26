"use client";

import { formatMoneyCompact, formatSignedPct } from "@/features/finance";
import { ForecastCell, ForecastTag } from "./finance-cells";

import type { FinanceConsoleModel } from "./use-finance-console";

export function FinanceProjectForecast({ panel }: { panel: FinanceConsoleModel }) {
  const { forecast, projects, scope } = panel;
  return (
    <div className="mt-4">
      <h3 className="text-[12px] font-semibold text-ink-2">Per project{scope === "own" ? " — your projects" : ""}</h3>
      <div className="mt-1.5 overflow-x-auto">
        <table className="w-full min-w-[880px] border-collapse text-left text-[11px]">
          <thead>
            <tr className="text-[9px] uppercase tracking-wide text-ink-3">
              <th scope="col" className="py-1 pr-2 font-semibold">Project</th>
              <th scope="col" className="py-1 pr-2 text-right font-semibold">Revenue forecast<ForecastTag /></th>
              <th scope="col" className="py-1 pr-2 text-right font-semibold">Cost forecast<ForecastTag /></th>
              <th scope="col" className="py-1 pr-2 text-right font-semibold">YoY {forecast.portfolio.yearOverYear.year}<ForecastTag /></th>
              <th scope="col" className="py-1 font-semibold">Streams</th>
            </tr>
          </thead>
          <tbody>
            {forecast.projects.map((projectForecast) => {
              const meta = projects.find((entry) => entry.id === projectForecast.projectId);
              const yoyRange = projectForecast.yearOverYear.projectedYearYoyRange;
              return (
                <tr key={projectForecast.projectId} className="border-t border-line align-top">
                  <td className="py-1.5 pr-2">
                    <span className="font-mono text-[10px] font-semibold text-ink-2">{meta?.code ?? `#${projectForecast.projectId}`}</span>
                    <span className="ml-1 font-semibold">{meta?.name ?? "Project"}</span>
                    <span className="mt-0.5 block text-[9px] text-ink-3">
                      {projectForecast.revenue.recordedMonths} recorded revenue months · {projectForecast.cost.recordedMonths} cost months
                    </span>
                  </td>
                  <td className="py-1.5 pr-2 text-right"><ForecastCell trend={projectForecast.revenue} /></td>
                  <td className="py-1.5 pr-2 text-right"><ForecastCell trend={projectForecast.cost} /></td>
                  <td className="py-1.5 pr-2 text-right">
                    {yoyRange ? (
                      <span className="whitespace-nowrap font-mono tabular-nums">
                        {formatSignedPct(yoyRange[0])} … {formatSignedPct(yoyRange[1])}
                      </span>
                    ) : (
                      <span className="text-[10px] leading-snug text-clay-800">insufficient record</span>
                    )}
                  </td>
                  <td className="py-1.5">
                    <span className="flex flex-wrap gap-1">
                      {projectForecast.streams.map((stream) =>
                        stream.forecast.kind === "projected" ? (
                          <span
                            key={stream.stream}
                            className="inline-flex items-center gap-1 rounded-full bg-lake-50 px-2 py-0.5 text-[9px] font-semibold text-lake-800"
                            title={`${stream.forecast.recordedMonths} recorded months · σ ${formatMoneyCompact(stream.forecast.residualStdDevMinor)} · ${stream.forecast.direction}`}
                          >
                            {stream.label} · {stream.forecast.confidence}%
                          </span>
                        ) : (
                          <span
                            key={stream.stream}
                            className="inline-flex items-center gap-1 rounded-full border border-dashed border-clay-300 px-2 py-0.5 text-[9px] font-semibold text-clay-800"
                            title={stream.forecast.reason}
                          >
                            {stream.label} · insufficient ({stream.forecast.recordedMonths} mo)
                          </span>
                        ),
                      )}
                      {projectForecast.streams.length === 0 && <span className="text-[10px] text-ink-3">no revenue recorded</span>}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-[10px] leading-snug text-ink-3">
        The first forecast column is the in-progress month. A stream needs three recorded months before it is projected; below that the chip says{" "}
        <em>insufficient record</em> instead of inventing a number.
      </p>
    </div>
  );
}
