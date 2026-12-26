"use client";

import { Progress } from "@/components/ui";
import { burnWidth, formatMoney, formatPercent } from "@/features/finance";
import { Variance } from "./finance-cells";

import type { FinanceConsoleModel } from "./use-finance-console";

export function FinanceBudgetsTable({ panel }: { panel: FinanceConsoleModel }) {
  const { budgets, lines, scope, totals } = panel;
  return (
  <section className="card mt-4 overflow-hidden" aria-label="Project budgets">
    <div className="overflow-x-auto">
      <table className="w-full min-w-[980px] border-collapse text-left text-[12px]">
        <thead>
          <tr className="bg-paper text-[10px] tracking-wide uppercase text-ink-3">
            <th scope="col" className="px-3 py-2 font-semibold">Project</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Budget</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Labour</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Ledger</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Spent</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Committed</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Variance</th>
            <th scope="col" className="px-3 py-2 font-semibold">Burn</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Cost / point</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.projectId} className="border-t border-line align-top">
              <td className="px-3 py-2">
                <span className="font-mono text-[11px] font-semibold text-ink-2">{line.code}</span>
                <span className="ml-1.5 font-semibold">{line.name}</span>
                <span className="mt-0.5 block text-[10px] text-ink-3">
                  Lead {line.leadName} · {line.progress}% delivered
                  {line.noSprintRecord ? " · no sprint recorded" : ` · ${line.deliveredPoints} pts delivered`}
                </span>
              </td>
              <td className="px-3 py-2 text-right font-mono tabular-nums">{line.hasBudget ? formatMoney(line.budgetMinor) : "—"}</td>
              <td className="px-3 py-2 text-right font-mono tabular-nums">{formatMoney(line.labourSpentMinor)}</td>
              <td className="px-3 py-2 text-right font-mono tabular-nums">{formatMoney(line.ledgerSpentMinor)}</td>
              <td className="px-3 py-2 text-right font-mono tabular-nums">{formatMoney(line.actualSpentMinor)}</td>
              <td className="px-3 py-2 text-right font-mono tabular-nums text-ink-3">{formatMoney(line.committedSpendMinor)}</td>
              <td className="px-3 py-2 text-right">
                <Variance line={line} />
              </td>
              <td className="px-3 py-2">
                {line.hasBudget ? (
                  <span className="flex items-center gap-2">
                    <span className="w-16">
                      <Progress value={burnWidth(line)} label={`${line.code} burn`} />
                    </span>
                    <span className="font-mono text-[11px] tabular-nums">{line.burnPct}%</span>
                  </span>
                ) : (
                  <span className="text-[11px] text-ink-3">—</span>
                )}
              </td>
              <td className="px-3 py-2 text-right font-mono tabular-nums">
                {line.costPerPointMinor === null ? (
                  <span className="text-[11px] text-ink-3">no delivery yet</span>
                ) : (
                  formatMoney(line.costPerPointMinor)
                )}
              </td>
            </tr>
          ))}
          {lines.length === 0 && (
            <tr>
              <td colSpan={9} className="px-3 py-8 text-center text-ink-3">
                No project is visible in this view. Switch to the C-suite view or staff a project.
              </td>
            </tr>
          )}
        </tbody>
        {scope === "full" && lines.length > 0 && (
          <tfoot>
            <tr className="border-t-2 border-line bg-paper text-[12px] font-semibold">
              <td className="px-3 py-2">Portfolio</td>
              <td className="px-3 py-2 text-right font-mono tabular-nums">{formatMoney(totals.budgetMinor)}</td>
              <td className="px-3 py-2 text-right font-mono tabular-nums">{formatMoney(totals.labourSpentMinor)}</td>
              <td className="px-3 py-2 text-right font-mono tabular-nums">{formatMoney(totals.ledgerSpentMinor)}</td>
              <td className="px-3 py-2 text-right font-mono tabular-nums">{formatMoney(totals.actualSpentMinor)}</td>
              <td className="px-3 py-2 text-right font-mono tabular-nums">{formatMoney(totals.committedSpendMinor)}</td>
              <td className={`px-3 py-2 text-right font-mono tabular-nums ${totals.varianceMinor < 0 ? "text-clay-800" : "text-mint-800"}`}>
                {formatMoney(totals.varianceMinor)}
              </td>
              <td className="px-3 py-2 font-mono tabular-nums">{totals.budgetMinor ? formatPercent(totals.actualSpentMinor / totals.budgetMinor) : "—"}</td>
              <td className="px-3 py-2" />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  </section>
  );
}
