"use client";

import { formatMoneyCompact, formatPercent } from "@/features/finance";
import { Kpi } from "./finance-cells";

import type { FinanceConsoleModel } from "./use-finance-console";

export function FinanceKpis({ panel }: { panel: FinanceConsoleModel }) {
  const { lines, scope, totals } = panel;
  return (
    <>
    {scope === "full" ? (
      <section aria-label="Portfolio money" className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi
          label="Budget"
          value={formatMoneyCompact(totals.budgetMinor)}
          hint={`${lines.length} live ${lines.length === 1 ? "project" : "projects"} · ${totals.withoutBudget} without a budget`}
        />
        <Kpi
          label="Spent to date"
          value={formatMoneyCompact(totals.actualSpentMinor)}
          hint={`${formatMoneyCompact(totals.labourSpentMinor)} labour · ${formatMoneyCompact(totals.ledgerSpentMinor)} ledger`}
          tone={totals.varianceMinor < 0 ? "text-clay-800" : "text-ink"}
        />
        <Kpi
          label="Committed ahead"
          value={formatMoneyCompact(totals.committedSpendMinor)}
          hint="Labour cost of points still open in the live sprints"
        />
        <Kpi
          label="Variance"
          value={`${totals.varianceMinor < 0 ? "−" : "+"}${formatMoneyCompact(Math.abs(totals.varianceMinor))}`}
          hint={totals.overBudget ? `${totals.overBudget} over budget` : "Nothing is over budget"}
          tone={totals.varianceMinor < 0 ? "text-clay-800" : "text-mint-800"}
        />
        <Kpi
          label="Burn"
          value={totals.budgetMinor ? formatPercent(totals.actualSpentMinor / totals.budgetMinor) : "—"}
          hint={`${totals.deliveredPoints} recorded points delivered`}
        />
      </section>
    ) : (
      <section aria-label="Your project money" className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Budget" value={formatMoneyCompact(totals.budgetMinor)} hint={`${lines.length} of your projects`} />
        <Kpi label="Spent to date" value={formatMoneyCompact(totals.actualSpentMinor)} hint="Labour plus ledger" />
        <Kpi
          label="Variance"
          value={`${totals.varianceMinor < 0 ? "−" : "+"}${formatMoneyCompact(Math.abs(totals.varianceMinor))}`}
          hint="Against the approved budget"
          tone={totals.varianceMinor < 0 ? "text-clay-800" : "text-mint-800"}
        />
        <Kpi label="Burn" value={totals.budgetMinor ? formatPercent(totals.actualSpentMinor / totals.budgetMinor) : "—"} hint="Spend over budget" />
      </section>
    )}
    </>
  );
}
