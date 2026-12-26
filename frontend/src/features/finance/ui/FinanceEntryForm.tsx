"use client";

import { Plus, Receipt } from "lucide-react";
import { FINANCE_CATEGORIES, FINANCE_CATEGORY_LABEL } from "@/features/finance";

import type { FinanceConsoleModel } from "./use-finance-console";

export function FinanceEntryForm({ panel }: { panel: FinanceConsoleModel }) {
  const { busy, canWrite, entryAmount, entryCategory, entryDate, entryDescription, entryFields, entryProject, projects, setEntryAmount, setEntryCategory, setEntryDate, setEntryDescription, setEntryProject, submitEntry } = panel;
  return (
    <section className="card p-4" aria-labelledby="ledger-form">
      <h2 id="ledger-form" className="flex items-center gap-1.5 font-display text-[15px] font-bold">
        <Receipt size={15} className="text-lake-500" aria-hidden="true" /> Record a cost
      </h2>
      <p className="mt-1 text-[12px] leading-relaxed text-ink-2">
        Non-labour spend goes into an append-only ledger: licences, infrastructure, vendors, travel. Mistakes are
        corrected with an <em>adjustment</em> row, never by editing history.
      </p>

      <form
        className="mt-3 space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void submitEntry();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="finance-entry-project" className="label">
              Project
            </label>
            <select
              id="finance-entry-project"
              className="field"
              value={entryProject}
              onChange={(event) => setEntryProject(Number(event.target.value))}
              disabled={!canWrite}
            >
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.code} — {project.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="finance-entry-category" className="label">
              Category
            </label>
            <select
              id="finance-entry-category"
              className="field"
              value={entryCategory}
              onChange={(event) => setEntryCategory(event.target.value)}
              disabled={!canWrite}
            >
              {FINANCE_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {FINANCE_CATEGORY_LABEL[category]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="finance-entry-description" className="label">
            Description
          </label>
          <input
            id="finance-entry-description"
            className="field"
            maxLength={200}
            value={entryDescription}
            onChange={(event) => setEntryDescription(event.target.value)}
            placeholder="Cloud hosting, November"
            disabled={!canWrite}
            aria-invalid={Boolean(entryFields.description)}
            aria-describedby={entryFields.description ? "finance-entry-description-err" : undefined}
          />
          {entryFields.description && (
            <p id="finance-entry-description-err" className="error-text">
              {entryFields.description}
            </p>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="finance-entry-amount" className="label">
              Amount (IDR)
            </label>
            <input
              id="finance-entry-amount"
              className="field font-mono"
              inputMode="numeric"
              value={entryAmount}
              onChange={(event) => setEntryAmount(event.target.value)}
              placeholder="12500000"
              disabled={!canWrite}
              aria-invalid={Boolean(entryFields.amountMinor)}
              aria-describedby={entryFields.amountMinor ? "finance-entry-amount-err" : undefined}
            />
            {entryFields.amountMinor && (
              <p id="finance-entry-amount-err" className="error-text">
                {entryFields.amountMinor}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="finance-entry-date" className="label">
              Incurred on
            </label>
            <input
              id="finance-entry-date"
              type="date"
              className="field"
              value={entryDate}
              onChange={(event) => setEntryDate(event.target.value)}
              disabled={!canWrite}
              aria-invalid={Boolean(entryFields.incurredOn)}
              aria-describedby={entryFields.incurredOn ? "finance-entry-date-err" : undefined}
            />
            {entryFields.incurredOn && (
              <p id="finance-entry-date-err" className="error-text">
                {entryFields.incurredOn}
              </p>
            )}
          </div>
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy || !canWrite || !entryProject}>
          <Plus size={15} aria-hidden="true" /> Record cost
        </button>
      </form>
    </section>
  );
}
