import type { Rank } from "@/shared/rank";

/** Ranks allowed to set budgets and record cost entries (tool vocabulary). */
export const FINANCE_WRITE_RANKS: ReadonlySet<Rank> = new Set(["ceo", "cfo", "cto"]);

/** Ranks allowed to record revenue entries (tool vocabulary). */
export const REVENUE_WRITE_RANKS: ReadonlySet<Rank> = new Set(["ceo", "cfo"]);

export function isRimoraFinanceWriteRank(rank: Rank): boolean {
  return FINANCE_WRITE_RANKS.has(rank);
}

export interface BudgetSetInput {
  projectId: number;
  budgetMinor: number;
  ratePerPointMinor: number;
  note: string;
}

export interface FinanceEntryAddInput {
  kind: "cost" | "revenue";
  projectId: number;
  categoryOrStream: string;
  description: string;
  amountMinor: number;
  date: string;
}
