"use client";

import { CircleAlert } from "lucide-react";
import { Chip, PageHeader } from "@/components/ui";
import {
  FINANCE_VIEWS, FINANCE_VIEW_DESCRIPTION, FINANCE_VIEW_LABEL, formatMoney, formatMoneyCompact,
} from "@/features/finance";
import { useFinanceConsole, type FinanceConsoleProps } from "./use-finance-console";
import { FinanceKpis } from "./FinanceKpis";
import { FinanceForecast } from "./FinanceForecast";
import { FinanceBudgetsTable } from "./FinanceBudgetsTable";
import { FinanceBudgetForm } from "./FinanceBudgetForm";
import { FinanceEntryForm } from "./FinanceEntryForm";
import { FinanceRevenueForm } from "./FinanceRevenueForm";
import { FinanceLedgerList } from "./FinanceLedgerList";
import { FinanceRevenueList } from "./FinanceRevenueList";

export function FinanceConsole(props: FinanceConsoleProps) {
  const panel = useFinanceConsole(props);
  const { actingName, busy, flash, scope, switchView, totals, view } = panel;
  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 py-8 sm:px-8 lg:py-12">
      <PageHeader eyebrow={`Finance · ${FINANCE_VIEW_LABEL[view]}`} title="Budgets, ledger and the cost of delivery">
        {scope === "full"
          ? "Approved budgets, the append-only cost and revenue ledgers, the labour cost of delivered points — and a forecast computed from the recorded history, always shown as a range with its confidence."
          : "Your projects only: the budget set for each one, what has been spent, what is left — and its forecast, read-only. The portfolio rollup stays with the C-suite."}
      </PageHeader>

      <div className="mt-4 flex flex-wrap items-center gap-2 text-[12px] text-ink-2">
        <Chip tone={scope === "full" ? "lake" : "neutral"} dot>
          Viewing as {FINANCE_VIEW_LABEL[view]} · {actingName}
        </Chip>
        <Chip tone="mint">{formatMoney(totals.budgetMinor || 0)} budgeted</Chip>
        <Chip tone={totals.varianceMinor < 0 ? "clay" : "neutral"}>
          {totals.varianceMinor < 0 ? "Over" : "Under"} by {formatMoneyCompact(Math.abs(totals.varianceMinor))}
        </Chip>
        <span className="ml-auto text-[11px] text-ink-3">{FINANCE_VIEW_DESCRIPTION[view]}</span>
      </div>

      <div role="tablist" aria-label="Finance view" className="mt-3 flex flex-wrap gap-1.5">
        {FINANCE_VIEWS.map((entry) => (
          <button
            key={entry}
            type="button"
            role="tab"
            aria-selected={entry === view}
            disabled={busy}
            onClick={() => void switchView(entry)}
            className={`rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors ${
              entry === view ? "bg-ink text-on-ink" : "bg-paper text-ink-2 ring-1 ring-line ring-inset hover:text-ink"
            }`}
          >
            {FINANCE_VIEW_LABEL[entry]}
          </button>
        ))}
      </div>

      {flash && (
        <p
          role={flash.tone === "error" ? "alert" : "status"}
          className={`mt-3 rounded-xl border px-3 py-2 text-[12px] ${
            flash.tone === "error" ? "border-clay-300 bg-clay-100 text-clay-800" : "border-mint-300 bg-mint-50 text-mint-800"
          }`}
        >
          {flash.text}
        </p>
      )}
      <FinanceKpis panel={panel} />
      <FinanceForecast panel={panel} />
      <FinanceBudgetsTable panel={panel} />

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <FinanceBudgetForm panel={panel} />
        <FinanceEntryForm panel={panel} />
        <FinanceRevenueForm panel={panel} />
      </div>

      <FinanceLedgerList panel={panel} />
      <FinanceRevenueList panel={panel} />

    <p className="mt-4 flex items-start gap-1.5 rounded-xl border border-line bg-paper px-3 py-2 text-[11px] leading-relaxed text-ink-3">
      <CircleAlert size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>
        Every amount is stored as an integer rupiah and formatted as IDR. Labour cost = points recorded as delivered in{" "}
        <code className="font-mono">project_sprints</code> × the project rate; a project with no recorded sprint says so
        on its line instead of estimating delivery. The forecast is computed by{" "}
        <code className="font-mono">src/features/finance/domain/forecast.ts</code> from the recorded{" "}
        <code className="font-mono">revenue_entries</code> and <code className="font-mono">finance_entries</code> rows and is
        always shown as a range with its confidence — never as a recorded fact, and never on a single number. The view
        switch is a simulation, like the project board&apos;s role switch; it changes the finance lens, not identity. In normal mode, staff access is separately checked with a revocable session on the one shared workspace login, which does not distinguish individual people. Demo mode is unauthenticated and is identified by the persistent banner.
      </span>
    </p>
    </div>
  );
}
