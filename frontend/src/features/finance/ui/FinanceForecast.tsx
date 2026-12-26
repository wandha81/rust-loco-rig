"use client";

import { Info, TrendingUp } from "lucide-react";
import { Chip } from "@/components/ui";
import { formatMoney, formatMoneyCompact, formatSignedPct } from "@/features/finance";
import { Confidence, ForecastCell, ForecastRange, ForecastTag, Kpi, Variance, YoYDelta, monthLabel } from "./finance-cells";
import { FinanceMonthTable } from "./FinanceMonthTable";
import { FinanceYoYTable } from "./FinanceYoYTable";
import { FinanceProjectForecast } from "./FinanceProjectForecast";
import type { FinanceConsoleModel } from "./use-finance-console";

export function FinanceForecast({ panel }: { panel: FinanceConsoleModel }) {
  const { forecast, scope } = panel;
  return (
    <section className="card mt-4 p-4" aria-labelledby="forecast-section">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="forecast-section" className="flex items-center gap-1.5 font-display text-[15px] font-bold">
          <TrendingUp size={15} className="text-lake-500" aria-hidden="true" /> Forecast — computed from the records, never invented
        </h2>
        <span className="text-[11px] text-ink-3">Trend of complete recorded months · band = trend ± 1σ · as of {forecast.today}</span>
      </div>
      <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-ink-2">
        Everything in this section is a <strong>forecast</strong>: derived by{" "}
        <code className="font-mono">src/features/finance/domain/forecast.ts</code> from the recorded revenue and cost ledgers, always shown as a range with its
        confidence, and never mixed with recorded amounts. A series with fewer than three recorded months reports{" "}
        <em>insufficient record</em> and projects nothing; the in-progress month is shown month-to-date and is excluded from the trend.
      </p>

      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-3">
        {(() => {
          const rev = forecast.portfolio.revenue;
          const cost = forecast.portfolio.cost;
          const yoy = forecast.portfolio.yearOverYear;
          const nextMonthLabel = monthLabel(rev.points[0]?.month ?? forecast.today.slice(0, 7));
          return (
            <>
              <div className="card flex flex-col p-4">
                <p className="text-[12px] font-medium text-ink-2">Revenue — {nextMonthLabel}<ForecastTag /></p>
                {rev.kind === "projected" && rev.points[0] ? (
                  <>
                    <p className="mt-1 font-display text-xl leading-tight font-bold tabular-nums">
                      <ForecastRange compact lowMinor={rev.points[0].lowMinor} highMinor={rev.points[0].highMinor} />
                    </p>
                    <p className="mt-1.5 text-[11px] leading-snug text-ink-2">
                      <Confidence value={rev.confidence} label={rev.confidenceLabel} /> · {rev.direction} · {rev.recordedMonths}/{rev.windowMonths} months recorded
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-1 font-display text-xl leading-tight font-bold">Insufficient record</p>
                    <p className="mt-1.5 text-[11px] leading-snug text-ink-3">{rev.reason}</p>
                  </>
                )}
              </div>
              <div className="card flex flex-col p-4">
                <p className="text-[12px] font-medium text-ink-2">Cost — {nextMonthLabel}<ForecastTag /></p>
                {cost.kind === "projected" && cost.points[0] ? (
                  <>
                    <p className="mt-1 font-display text-xl leading-tight font-bold tabular-nums">
                      <ForecastRange compact lowMinor={cost.points[0].lowMinor} highMinor={cost.points[0].highMinor} />
                    </p>
                    <p className="mt-1.5 text-[11px] leading-snug text-ink-2">
                      <Confidence value={cost.confidence} label={cost.confidenceLabel} /> · {cost.direction} · {cost.recordedMonths}/{cost.windowMonths} months recorded
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-1 font-display text-xl leading-tight font-bold">Insufficient record</p>
                    <p className="mt-1.5 text-[11px] leading-snug text-ink-3">{cost.reason}</p>
                  </>
                )}
              </div>
              <div className="card col-span-2 flex flex-col p-4 lg:col-span-1">
                <p className="text-[12px] font-medium text-ink-2">YoY {yoy.year} vs {yoy.priorYear} (projected)<ForecastTag /></p>
                {yoy.projectedYearYoyRange ? (
                  <>
                    <p className="mt-1 font-display text-xl leading-tight font-bold tabular-nums">
                      {formatSignedPct(yoy.projectedYearYoyRange[0])} … {formatSignedPct(yoy.projectedYearYoyRange[1])}
                    </p>
                    <p className="mt-1.5 text-[11px] leading-snug text-ink-2">
                      Projected full year ({formatMoneyCompact(yoy.projectedYearLowMinor ?? 0)} – {formatMoneyCompact(yoy.projectedYearHighMinor ?? 0)}) vs {yoy.priorYear} actual ({yoy.priorTotalMinor !== null ? formatMoneyCompact(yoy.priorTotalMinor) : "no complete year on record"})
                      {yoy.confidence !== null && <> · <Confidence value={yoy.confidence} label={yoy.confidenceLabel ?? "thin"} /></>}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-1 font-display text-xl leading-tight font-bold">Insufficient record</p>
                    <p className="mt-1.5 text-[11px] leading-snug text-ink-3">{yoy.reason}</p>
                  </>
                )}
              </div>
            </>
          );
        })()}
      </div>
      <div className="mt-2 space-y-0.5 text-[11px] leading-snug text-ink-3">
        <p><Info size={11} className="mr-1 inline align-[-1px]" aria-hidden="true" />Revenue inputs — {forecast.portfolio.revenue.inputs || forecast.portfolio.revenue.reason}</p>
        <p><Info size={11} className="mr-1 inline align-[-1px]" aria-hidden="true" />Cost inputs — {forecast.portfolio.cost.inputs || forecast.portfolio.cost.reason}</p>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <div>
          <h3 className="text-[12px] font-semibold text-ink-2">Recorded vs forecast, month by month</h3>
          <div className="mt-1.5 overflow-x-auto">
            <table className="w-full min-w-[440px] border-collapse text-left text-[11px]">
              <thead>
                <tr className="text-[9px] uppercase tracking-wide text-ink-3">
                  <th scope="col" className="py-1 pr-2 font-semibold">Month</th>
                  <th scope="col" className="py-1 pr-2 text-right font-semibold">Rev. actual</th>
                  <th scope="col" className="py-1 pr-2 text-right font-semibold">Rev. forecast</th>
                  <th scope="col" className="py-1 pr-2 text-right font-semibold">Cost actual</th>
                  <th scope="col" className="py-1 text-right font-semibold">Cost forecast</th>
                </tr>
              </thead>
              <tbody>
                {forecast.portfolio.months.map((row) => (
                  <tr key={row.month} className="border-t border-line align-middle">
                    <td className="py-1 pr-2 whitespace-nowrap font-medium">
                      {monthLabel(row.month)}
                      {row.kind === "current" && <Chip tone="plum">to date</Chip>}
                    </td>
                    <td className="py-1 pr-2 text-right font-mono tabular-nums">{row.revenueActualMinor === null ? "—" : formatMoney(row.revenueActualMinor)}</td>
                    <td className="py-1 pr-2 text-right">
                      {row.revenueLowMinor !== null ? (
                        <>
                          <ForecastRange compact lowMinor={row.revenueLowMinor} highMinor={row.revenueHighMinor ?? row.revenueLowMinor} />
                          <span className="block"><Confidence value={row.revenueConfidence ?? 0} label={row.revenueConfidenceLabel ?? "thin"} /></span>
                        </>
                      ) : row.revenueKind === "insufficient" ? (
                        <span className="text-[10px] text-clay-800">insufficient record</span>
                      ) : "—"}
                    </td>
                    <td className="py-1 pr-2 text-right font-mono tabular-nums">{row.costActualMinor === null ? "—" : formatMoney(row.costActualMinor)}</td>
                    <td className="py-1 text-right">
                      {row.costLowMinor !== null ? (
                        <>
                          <ForecastRange compact lowMinor={row.costLowMinor} highMinor={row.costHighMinor ?? row.costLowMinor} />
                          <span className="block"><Confidence value={row.costConfidence ?? 0} label={row.costConfidenceLabel ?? "thin"} /></span>
                        </>
                      ) : row.costKind === "insufficient" ? (
                        <span className="text-[10px] text-clay-800">insufficient record</span>
                      ) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-[10px] leading-snug text-ink-3">Recorded cells are sums of stored ledger rows. Forecast cells carry the ±1σ band and confidence; nothing in a forecast column is an actual.</p>
        </div>
      <FinanceMonthTable panel={panel} />
      <FinanceYoYTable panel={panel} />
    </div>
    <FinanceProjectForecast panel={panel} />
    </section>
  );
}
