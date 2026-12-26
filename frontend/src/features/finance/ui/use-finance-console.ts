"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { addFinanceEntry, addRevenueEntry, saveProjectBudget, setFinanceView } from "@/features/finance/server/actions";
import type {
  FinanceEntryDTO, FinanceForecast, FinanceProjectLineDTO, FinanceTotalsDTO, FinanceView,
  ProjectBudgetDTO, RevenueEntryDTO,
} from "@/features/finance";
import type { ProjectOption } from "./finance-cells";
import { today } from "./finance-cells";

export interface FinanceConsoleProps {
  view: FinanceView;
  canWrite: boolean;
  scope: "full" | "own";
  projects: ProjectOption[];
  budgets: ProjectBudgetDTO[];
  lines: FinanceProjectLineDTO[];
  totals: FinanceTotalsDTO;
  entries: FinanceEntryDTO[];
  actingName: string;
  revenueEntries: RevenueEntryDTO[];
  forecast: FinanceForecast;
  canWriteRevenue: boolean;
}

export type FinanceConsoleModel = ReturnType<typeof useFinanceConsole>;

/**
 * FinanceConsole state and actions: the budget/ledger/revenue forms,
 * busy/flash, and the view switch. Extracted verbatim from the console
 * (slice 4ad); sections destructure this model.
 */
export function useFinanceConsole({ view, canWrite, scope, projects, budgets, lines, totals, entries, actingName, revenueEntries, forecast, canWriteRevenue }: FinanceConsoleProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const budgetByProject = useMemo(() => new Map(budgets.map((budget) => [budget.projectId, budget])), [budgets]);
  const [budgetProject, setBudgetProject] = useState<number>(projects[0]?.id ?? 0);
  const currentBudget = budgetByProject.get(budgetProject);
  const [budgetValue, setBudgetValue] = useState<string>(currentBudget ? String(currentBudget.budgetMinor) : "");
  const [rateValue, setRateValue] = useState<string>(currentBudget ? String(currentBudget.ratePerPointMinor) : "");
  const [budgetNote, setBudgetNote] = useState<string>(currentBudget?.note ?? "");
  const [budgetFields, setBudgetFields] = useState<Record<string, string>>({});

  const [entryProject, setEntryProject] = useState<number>(projects[0]?.id ?? 0);
  const [entryCategory, setEntryCategory] = useState<string>("licences");
  const [entryDescription, setEntryDescription] = useState<string>("");
  const [entryAmount, setEntryAmount] = useState<string>("");
  const [entryDate, setEntryDate] = useState<string>(today());
  const [entryFields, setEntryFields] = useState<Record<string, string>>({});

  const [revenueProject, setRevenueProject] = useState<number>(projects[0]?.id ?? 0);
  const [revenueStream, setRevenueStream] = useState<string>("licences");
  const [revenueDescription, setRevenueDescription] = useState<string>("");
  const [revenueAmount, setRevenueAmount] = useState<string>("");
  const [revenueDate, setRevenueDate] = useState<string>(today());
  const [revenueFields, setRevenueFields] = useState<Record<string, string>>({});

  function pickBudgetProject(id: number) {
    setBudgetProject(id);
    const budget = budgetByProject.get(id);
    setBudgetValue(budget ? String(budget.budgetMinor) : "");
    setRateValue(budget ? String(budget.ratePerPointMinor) : "");
    setBudgetNote(budget?.note ?? "");
    setBudgetFields({});
  }

  async function switchView(next: FinanceView) {
    if (busy || next === view) return;
    setBusy(true);
    setFlash(null);
    try {
      const result = await setFinanceView(next);
      if (result.ok) router.refresh();
      else setFlash({ tone: "error", text: result.error });
    } catch {
      setFlash({ tone: "error", text: "The finance view could not be switched. Please try again." });
    } finally {
      setBusy(false);
    }
  }

  async function submitBudget() {
    if (busy || !canWrite) return;
    setBusy(true);
    setFlash(null);
    setBudgetFields({});
    try {
      const result = await saveProjectBudget({
        projectId: budgetProject,
        budgetMinor: budgetValue,
        ratePerPointMinor: rateValue,
        note: budgetNote,
      });
      if (result.ok) {
        setFlash({ tone: "ok", text: "Budget saved. It is part of every figure on this page from now on." });
        router.refresh();
      } else {
        setBudgetFields(result.fields ?? {});
        setFlash({ tone: "error", text: result.error });
      }
    } catch {
      setFlash({ tone: "error", text: "The budget could not be saved. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function submitEntry() {
    if (busy || !canWrite) return;
    setBusy(true);
    setFlash(null);
    setEntryFields({});
    try {
      const result = await addFinanceEntry({
        projectId: entryProject,
        category: entryCategory,
        description: entryDescription,
        amountMinor: entryAmount,
        incurredOn: entryDate,
      });
      if (result.ok) {
        setEntryDescription("");
        setEntryAmount("");
        setFlash({ tone: "ok", text: "Cost recorded. The ledger is append-only; corrections are adjustment rows." });
        router.refresh();
      } else {
        setEntryFields(result.fields ?? {});
        setFlash({ tone: "error", text: result.error });
      }
    } catch {
      setFlash({ tone: "error", text: "The cost could not be recorded. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function submitRevenue() {
    if (busy || !canWriteRevenue) return;
    setBusy(true);
    setFlash(null);
    setRevenueFields({});
    try {
      const result = await addRevenueEntry({
        projectId: revenueProject,
        stream: revenueStream,
        description: revenueDescription,
        amountMinor: revenueAmount,
        recognisedOn: revenueDate,
      });
      if (result.ok) {
        setRevenueDescription("");
        setRevenueAmount("");
        setFlash({ tone: "ok", text: "Revenue recorded. The ledger is append-only; corrections are adjustment rows." });
        router.refresh();
      } else {
        setRevenueFields(result.fields ?? {});
        setFlash({ tone: "error", text: result.error });
      }
    } catch {
      setFlash({ tone: "error", text: "The revenue could not be recorded. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return {
    actingName, budgetByProject, budgetFields, currentBudget, entryAmount, entryCategory, entryDate, entryDescription, entryFields, entryProject,
    budgetNote, budgetProject, budgetValue, budgets, busy, canWrite, canWriteRevenue, entries,
    flash, forecast, lines, projects, rateValue, revenueAmount, revenueDate, revenueDescription,
    revenueEntries, revenueFields, revenueProject, revenueStream, router, saveProjectBudget,
    scope, setBudgetFields, setBudgetNote, setBudgetProject, setBudgetValue, setEntryAmount,
    setEntryCategory, setEntryDate, setEntryDescription, setEntryFields, setEntryProject,
    setRateValue, setRevenueAmount, setRevenueDate, setRevenueDescription, setRevenueFields,
    setRevenueProject, setRevenueStream, setFinanceView, switchView, submitBudget, submitEntry,
    submitRevenue, pickBudgetProject, totals, view,
  };
}
