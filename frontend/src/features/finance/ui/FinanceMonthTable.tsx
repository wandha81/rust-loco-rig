"use client";

import { Chip } from "@/components/ui";
import { formatMoney } from "@/features/finance";
import { Confidence, ForecastRange, ForecastTag, monthLabel } from "./finance-cells";

import type { FinanceConsoleModel } from "./use-finance-console";

export function FinanceMonthTable({ panel }: { panel: FinanceConsoleModel }) {
  const { forecast } = panel;
  return (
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
  );
}
