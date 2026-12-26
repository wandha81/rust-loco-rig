"use client";

import { Lock, TrendingUp } from "lucide-react";
import { REVENUE_STREAMS, REVENUE_STREAM_LABEL } from "@/features/finance";

import type { FinanceConsoleModel } from "./use-finance-console";

export function FinanceRevenueForm({ panel }: { panel: FinanceConsoleModel }) {
  const { busy, canWriteRevenue, projects, revenueAmount, revenueDate, revenueDescription, revenueFields, revenueProject, revenueStream, setRevenueAmount, setRevenueDate, setRevenueDescription, setRevenueProject, setRevenueStream, submitRevenue } = panel;
  return (
    <section className="card p-4" aria-labelledby="revenue-form">
      <h2 id="revenue-form" className="flex items-center gap-1.5 font-display text-[15px] font-bold">
        <TrendingUp size={15} className="text-lake-500" aria-hidden="true" /> Record revenue
      </h2>
      <p className="mt-1 text-[12px] leading-relaxed text-ink-2">
        Recognised revenue goes into an append-only ledger by stream. Corrections are <em>adjustment</em> rows with a negative amount,
        never edits — the forecast reads only this ledger (and the cost ledger), so recorded actuals are all it ever sees.
      </p>

      {!canWriteRevenue && (
        <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-line bg-paper px-2.5 py-2 text-[11px] leading-relaxed text-ink-3">
          <Lock size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
          Only the CEO and the CFO can record revenue actuals. This view may read the forecast but cannot write it.
        </p>
      )}

      <form
        className="mt-3 space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void submitRevenue();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="finance-revenue-project" className="label">
              Project
            </label>
            <select
              id="finance-revenue-project"
              className="field"
              value={revenueProject}
              onChange={(event) => setRevenueProject(Number(event.target.value))}
              disabled={!canWriteRevenue}
            >
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.code} — {project.name}
                </option>
              ))}
            </select>
            {revenueFields.projectId && <p className="error-text">{revenueFields.projectId}</p>}
          </div>
          <div>
            <label htmlFor="finance-revenue-stream" className="label">
              Stream
            </label>
            <select
              id="finance-revenue-stream"
              className="field"
              value={revenueStream}
              onChange={(event) => setRevenueStream(event.target.value)}
              disabled={!canWriteRevenue}
            >
              {REVENUE_STREAMS.map((stream) => (
                <option key={stream} value={stream}>
                  {REVENUE_STREAM_LABEL[stream]}
                </option>
              ))}
            </select>
            {revenueFields.stream && <p className="error-text">{revenueFields.stream}</p>}
          </div>
        </div>
        <div>
          <label htmlFor="finance-revenue-description" className="label">
            Description
          </label>
          <input
            id="finance-revenue-description"
            className="field"
            maxLength={200}
            value={revenueDescription}
            onChange={(event) => setRevenueDescription(event.target.value)}
            placeholder="November retainer — Acme"
            disabled={!canWriteRevenue}
            aria-invalid={Boolean(revenueFields.description)}
            aria-describedby={revenueFields.description ? "finance-revenue-description-err" : undefined}
          />
          {revenueFields.description && (
            <p id="finance-revenue-description-err" className="error-text">
              {revenueFields.description}
            </p>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="finance-revenue-amount" className="label">
              Amount (IDR)
            </label>
            <input
              id="finance-revenue-amount"
              className="field font-mono"
              inputMode="numeric"
              value={revenueAmount}
              onChange={(event) => setRevenueAmount(event.target.value)}
              placeholder="18500000"
              disabled={!canWriteRevenue}
              aria-invalid={Boolean(revenueFields.amountMinor)}
              aria-describedby={revenueFields.amountMinor ? "finance-revenue-amount-err" : undefined}
            />
            {revenueFields.amountMinor && (
              <p id="finance-revenue-amount-err" className="error-text">
                {revenueFields.amountMinor}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="finance-revenue-date" className="label">
              Recognised on
            </label>
            <input
              id="finance-revenue-date"
              type="date"
              className="field"
              value={revenueDate}
              onChange={(event) => setRevenueDate(event.target.value)}
              disabled={!canWriteRevenue}
              aria-invalid={Boolean(revenueFields.recognisedOn)}
              aria-describedby={revenueFields.recognisedOn ? "finance-revenue-date-err" : undefined}
            />
            {revenueFields.recognisedOn && (
              <p id="finance-revenue-date-err" className="error-text">
                {revenueFields.recognisedOn}
              </p>
            )}
          </div>
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy || !canWriteRevenue || !revenueProject}>
          <TrendingUp size={15} aria-hidden="true" /> Record revenue
        </button>
      </form>
    </section>
  );
}
