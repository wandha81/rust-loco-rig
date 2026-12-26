import { FINANCE_CURRENCY } from "./finance";
import {
  FINANCE_CATEGORIES,
  REVENUE_STREAMS,
  type FinanceCategory,
  type FinanceEntryDTO,
  type ProjectBudgetDTO,
  type RevenueEntryDTO,
  type RevenueStream,
} from "./types";

export interface FinanceBudgetReadRow {
  projectId: number;
  currency: string;
  budgetMinor: number;
  ratePerPointMinor: number;
  note: string;
  updatedById: number | null;
  updatedAt: Date;
}

export interface FinanceCostReadRow {
  id: number;
  projectId: number;
  category: string;
  description: string;
  amountMinor: number;
  incurredOn: string;
  createdById: number | null;
  createdAt: Date;
}

export interface FinanceRevenueReadRow {
  id: number;
  projectId: number;
  stream: string;
  description: string;
  amountMinor: number;
  recognisedOn: string;
  createdById: number | null;
  createdAt: Date;
}

export interface FinanceReadProjection {
  budgets: ProjectBudgetDTO[];
  financeEntries: FinanceEntryDTO[];
  revenueEntries: RevenueEntryDTO[];
}

/**
 * Projects the three stored finance relations into the existing workspace read contract.
 * Invalid legacy categories/streams and missing actor names retain their established
 * fallbacks. This mapper is pure so the aggregate reader and focused fixtures share it.
 */
export function projectFinanceReadRows(input: {
  budgets: readonly FinanceBudgetReadRow[];
  costs: readonly FinanceCostReadRow[];
  revenues: readonly FinanceRevenueReadRow[];
  nameOf(id: number | null): string;
}): FinanceReadProjection {
  const budgets: ProjectBudgetDTO[] = input.budgets.map((row) => ({
    projectId: row.projectId,
    currency: row.currency || "IDR",
    budgetMinor: row.budgetMinor,
    ratePerPointMinor: row.ratePerPointMinor,
    note: row.note,
    updatedByName: input.nameOf(row.updatedById) || "System",
    updatedAt: row.updatedAt.toISOString(),
  }));

  const financeEntries: FinanceEntryDTO[] = input.costs.map((row) => ({
    id: row.id,
    projectId: row.projectId,
    category: (FINANCE_CATEGORIES as readonly string[]).includes(row.category)
      ? (row.category as FinanceCategory)
      : "other",
    description: row.description,
    amountMinor: row.amountMinor,
    incurredOn: row.incurredOn,
    createdByName: input.nameOf(row.createdById) || "System",
    createdAt: row.createdAt.toISOString(),
  }));

  const revenueEntries: RevenueEntryDTO[] = input.revenues.map((row) => ({
    id: row.id,
    projectId: row.projectId,
    stream: (REVENUE_STREAMS as readonly string[]).includes(row.stream)
      ? (row.stream as RevenueStream)
      : "other",
    description: row.description,
    amountMinor: row.amountMinor,
    recognisedOn: row.recognisedOn,
    createdByName: input.nameOf(row.createdById) || "System",
    createdAt: row.createdAt.toISOString(),
  }));

  return { budgets, financeEntries, revenueEntries };
}

export interface RimoraFinanceBudgetSummaryRow {
  projectId: number;
  budgetMinor: number;
  ratePerPointMinor: number;
  note: string;
}

export interface RimoraFinanceCostSummaryRow {
  id: number;
  projectId: number;
  category: string;
  description: string;
  amountMinor: number;
  incurredOn: string;
}

export interface RimoraFinanceRevenueSummaryRow {
  id: number;
  projectId: number;
  stream: string;
  description: string;
  amountMinor: number;
  recognisedOn: string;
}

export interface RimoraFinanceSummaryProjection {
  currency: "IDR";
  budgets: RimoraFinanceBudgetSummaryRow[];
  costEntries: RimoraFinanceCostSummaryRow[];
  revenueEntries: RimoraFinanceRevenueSummaryRow[];
}

/** The tool read shape is intentionally distinct from the human workspace projection. */
export function projectRimoraFinanceSummary(input: {
  budgets: readonly RimoraFinanceBudgetSummaryRow[];
  costs: readonly RimoraFinanceCostSummaryRow[];
  revenues: readonly RimoraFinanceRevenueSummaryRow[];
}): RimoraFinanceSummaryProjection {
  return {
    currency: FINANCE_CURRENCY,
    budgets: input.budgets.map(({ projectId, budgetMinor, ratePerPointMinor, note }) => ({
      projectId,
      budgetMinor,
      ratePerPointMinor,
      note,
    })),
    costEntries: input.costs.map(({ id, projectId, category, description, amountMinor, incurredOn }) => ({
      id,
      projectId,
      category,
      description,
      amountMinor,
      incurredOn,
    })),
    revenueEntries: input.revenues.map(({ id, projectId, stream, description, amountMinor, recognisedOn }) => ({
      id,
      projectId,
      stream,
      description,
      amountMinor,
      recognisedOn,
    })),
  };
}
