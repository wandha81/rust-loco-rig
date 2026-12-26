"use client";

import { Info } from "lucide-react";
import { FINANCE_CATEGORY_LABEL, formatMoney } from "@/features/finance";

import type { FinanceConsoleModel } from "./use-finance-console";

export function FinanceLedgerList({ panel }: { panel: FinanceConsoleModel }) {
  const { entries, projects, scope } = panel;
  return (
  <section className="card mt-4 p-4" aria-labelledby="ledger-list">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="ledger-list" className="font-display text-[15px] font-bold">
        Recent ledger entries
      </h2>
      <span className="text-[11px] text-ink-3">{entries.length} of the latest {scope === "full" ? "portfolio" : "visible"} rows</span>
    </div>
    {entries.length ? (
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-left text-[12px]">
          <thead>
            <tr className="text-[10px] tracking-wide uppercase text-ink-3">
              <th scope="col" className="py-1 pr-2 font-semibold">Date</th>
              <th scope="col" className="py-1 pr-2 font-semibold">Project</th>
              <th scope="col" className="py-1 pr-2 font-semibold">Category</th>
              <th scope="col" className="py-1 pr-2 font-semibold">Description</th>
              <th scope="col" className="py-1 pr-2 text-right font-semibold">Amount</th>
              <th scope="col" className="py-1 font-semibold">Recorded by</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => {
              const project = projects.find((option) => option.id === entry.projectId);
              return (
                <tr key={entry.id} className="border-t border-line">
                  <td className="py-1.5 pr-2 font-mono text-[11px] text-ink-3">{entry.incurredOn}</td>
                  <td className="py-1.5 pr-2 font-mono text-[11px]">{project?.code ?? `#${entry.projectId}`}</td>
                  <td className="py-1.5 pr-2 text-ink-2">{FINANCE_CATEGORY_LABEL[entry.category]}</td>
                  <td className="py-1.5 pr-2">{entry.description}</td>
                  <td className={`py-1.5 pr-2 text-right font-mono tabular-nums ${entry.amountMinor < 0 ? "text-mint-800" : ""}`}>
                    {formatMoney(entry.amountMinor)}
                  </td>
                  <td className="py-1.5 text-[11px] text-ink-3">{entry.createdByName}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    ) : (
      <p className="mt-2 flex items-center gap-1.5 text-[12px] text-ink-3">
        <Info size={13} aria-hidden="true" /> No cost has been recorded yet. Labour cost still derives from the sprints.
      </p>
    )}
  </section>
  );
}
