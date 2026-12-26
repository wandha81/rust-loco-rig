"use client";

import { formatMoney, formatSignedPct } from "@/features/finance";
import { Confidence, ForecastRange, ForecastTag, YoYDelta, monthLabel } from "./finance-cells";

import type { FinanceConsoleModel } from "./use-finance-console";

export function FinanceYoYTable({ panel }: { panel: FinanceConsoleModel }) {
  const { forecast } = panel;
  return (
      <div>
        <h3 className="text-[12px] font-semibold text-ink-2">Year over year — {forecast.portfolio.yearOverYear.year} vs {forecast.portfolio.yearOverYear.priorYear} (calendar, same month)</h3>
        <div className="mt-1.5 overflow-x-auto">
          <table className="w-full min-w-[360px] border-collapse text-left text-[11px]">
            <thead>
              <tr className="text-[9px] uppercase tracking-wide text-ink-3">
                <th scope="col" className="py-1 pr-2 font-semibold">Month</th>
                <th scope="col" className="py-1 pr-2 text-right font-semibold">{forecast.portfolio.yearOverYear.priorYear} actual</th>
                <th scope="col" className="py-1 pr-2 text-right font-semibold">{forecast.portfolio.yearOverYear.year}</th>
                <th scope="col" className="py-1 text-right font-semibold">Δ vs {forecast.portfolio.yearOverYear.priorYear}</th>
              </tr>
            </thead>
            <tbody>
              {forecast.portfolio.yearOverYear.months.map((month) => (
                <tr key={month.month} className="border-t border-line align-middle">
                  <td className="py-1 pr-2 whitespace-nowrap font-medium">{monthLabel(month.month)}</td>
                  <td className="py-1 pr-2 text-right font-mono tabular-nums">{month.priorMinor === null ? "no record" : formatMoney(month.priorMinor)}</td>
                  <td className="py-1 pr-2 text-right">
                    {month.currentKind === "actual" ? (
                      month.currentMinor === null ? "—" : <span className="font-mono tabular-nums">{formatMoney(month.currentMinor)}</span>
                    ) : month.forecast ? (
                      <>
                        <ForecastRange compact lowMinor={month.forecast.lowMinor} highMinor={month.forecast.highMinor} />
                        <ForecastTag />
                      </>
                    ) : (
                      <span className="text-[10px] text-clay-800">insufficient record</span>
                    )}
                  </td>
                  <td className="py-1 text-right"><YoYDelta month={month} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="mt-2 space-y-1 border-t border-line pt-2 text-[11px]">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <dt className="text-ink-3">{forecast.portfolio.yearOverYear.priorYear} full year — actual</dt>
            <dd className="font-mono tabular-nums">{forecast.portfolio.yearOverYear.priorTotalMinor === null ? "no complete prior year on record" : formatMoney(forecast.portfolio.yearOverYear.priorTotalMinor)}</dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <dt className="text-ink-3">{forecast.portfolio.yearOverYear.year} recorded to date ({forecast.portfolio.yearOverYear.ytdMonths} complete months{forecast.portfolio.yearOverYear.ytdComplete ? "" : "; window starts after January"})</dt>
            <dd className="font-mono tabular-nums">{formatMoney(forecast.portfolio.yearOverYear.ytdActualMinor)}</dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <dt className="text-ink-3">{forecast.portfolio.yearOverYear.year} projected full year<ForecastTag /></dt>
            <dd className="font-mono tabular-nums">
              {forecast.portfolio.yearOverYear.projectedYearLowMinor !== null && forecast.portfolio.yearOverYear.projectedYearHighMinor !== null ? (
                <>
                  <ForecastRange compact lowMinor={forecast.portfolio.yearOverYear.projectedYearLowMinor} highMinor={forecast.portfolio.yearOverYear.projectedYearHighMinor} />
                  {forecast.portfolio.yearOverYear.confidence !== null && (
                    <span className="ml-1"><Confidence value={forecast.portfolio.yearOverYear.confidence} label={forecast.portfolio.yearOverYear.confidenceLabel ?? "thin"} /></span>
                  )}
                </>
              ) : (
                <span className="text-[10px] text-clay-800">insufficient record</span>
              )}
            </dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <dt className="text-ink-3">Projected YoY, full year (range)<ForecastTag /></dt>
            <dd className="font-mono tabular-nums">
              {forecast.portfolio.yearOverYear.projectedYearYoyRange
                ? `${formatSignedPct(forecast.portfolio.yearOverYear.projectedYearYoyRange[0])} … ${formatSignedPct(forecast.portfolio.yearOverYear.projectedYearYoyRange[1])}`
                : "—"}
            </dd>
          </div>
        </dl>
        <p className="mt-1.5 text-[10px] leading-snug text-ink-3">
          Months already recorded compare actual vs actual. Months the year has not reached compare the {forecast.portfolio.yearOverYear.year} forecast
          against {forecast.portfolio.yearOverYear.priorYear} actuals, shown as a range of percentage-point deltas — never as one number. The projected
          full year is the recorded months plus the projected remainder.
        </p>
      </div>
  );
}
