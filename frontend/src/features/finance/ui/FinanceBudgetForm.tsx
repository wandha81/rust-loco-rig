"use client";

import { Coins, Lock, ShieldCheck } from "lucide-react";

import type { FinanceConsoleModel } from "./use-finance-console";

export function FinanceBudgetForm({ panel }: { panel: FinanceConsoleModel }) {
  const { budgetFields, budgetNote, budgetProject, budgetValue, budgets, busy, canWrite, currentBudget, pickBudgetProject, projects, rateValue, setBudgetFields, setBudgetNote, setBudgetValue, setRateValue, submitBudget } = panel;
  return (
    <section className="card p-4" aria-labelledby="budget-form">
      <h2 id="budget-form" className="flex items-center gap-1.5 font-display text-[15px] font-bold">
        <Coins size={15} className="text-mint-700" aria-hidden="true" /> Approved budget and labour rate
      </h2>
      <p className="mt-1 text-[12px] leading-relaxed text-ink-2">
        The budget is what the project may spend. The rate prices one delivered story point, so labour cost follows the
        recorded sprints instead of being typed in.
      </p>

      {!canWrite && (
        <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-line bg-paper px-2.5 py-2 text-[11px] leading-relaxed text-ink-3">
          <Lock size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
          Only the CEO, CFO and CTO finance views expose budget or ledger writes. Those role views are simulation controls, not human identity; staff sessions are required in normal mode.
        </p>
      )}

      <form
        className="mt-3 space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void submitBudget();
        }}
      >
        <div>
          <label htmlFor="finance-budget-project" className="label">
            Project
          </label>
          <select
            id="finance-budget-project"
            className="field"
            value={budgetProject}
            onChange={(event) => pickBudgetProject(Number(event.target.value))}
            disabled={!canWrite}
          >
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.code} — {project.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="finance-budget-amount" className="label">
              Budget (IDR)
            </label>
            <input
              id="finance-budget-amount"
              className="field font-mono"
              inputMode="numeric"
              value={budgetValue}
              onChange={(event) => setBudgetValue(event.target.value)}
              placeholder="250000000"
              disabled={!canWrite}
              aria-invalid={Boolean(budgetFields.budgetMinor)}
              aria-describedby={budgetFields.budgetMinor ? "finance-budget-amount-err" : undefined}
            />
            {budgetFields.budgetMinor && (
              <p id="finance-budget-amount-err" className="error-text">
                {budgetFields.budgetMinor}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="finance-budget-rate" className="label">
              Cost per point (IDR)
            </label>
            <input
              id="finance-budget-rate"
              className="field font-mono"
              inputMode="numeric"
              value={rateValue}
              onChange={(event) => setRateValue(event.target.value)}
              placeholder="750000"
              disabled={!canWrite}
              aria-invalid={Boolean(budgetFields.ratePerPointMinor)}
              aria-describedby={budgetFields.ratePerPointMinor ? "finance-budget-rate-err" : "finance-budget-rate-hint"}
            />
            {budgetFields.ratePerPointMinor ? (
              <p id="finance-budget-rate-err" className="error-text">
                {budgetFields.ratePerPointMinor}
              </p>
            ) : (
              <p id="finance-budget-rate-hint" className="mt-1 text-[11px] text-ink-3">
                {currentBudget ? `Saved ${currentBudget.updatedAt?.slice(0, 10)} by ${currentBudget.updatedByName}.` : "No rate set yet."}
              </p>
            )}
          </div>
        </div>
        <div>
          <label htmlFor="finance-budget-note" className="label">
            Note <span className="font-normal text-ink-3">· optional</span>
          </label>
          <input
            id="finance-budget-note"
            className="field"
            maxLength={240}
            value={budgetNote}
            onChange={(event) => setBudgetNote(event.target.value)}
            placeholder="Approved in the Q4 plan"
            disabled={!canWrite}
          />
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy || !canWrite || !budgetProject}>
          <ShieldCheck size={15} aria-hidden="true" /> Save budget
        </button>
      </form>
    </section>
  );
}
