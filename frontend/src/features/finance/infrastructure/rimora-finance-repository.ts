import "server-only";
import { desc, eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import type { BudgetRow } from "../application/budget";
import type { CostRow, RevenueRow } from "../application/ledger";
import type { RimoraFinanceSummaryReader } from "../application/rimora-summary";
import type { FinanceCategory, RevenueStream } from "../domain/types";

/**
 * RIMORA's bounded read adapter. Keep the tool's established caps, filters and date ordering;
 * presentation/projection belongs to the finance application and domain.
 */
export const rimoraFinanceSummaryReader: RimoraFinanceSummaryReader = {
  async read(projectId) {
    const budgetQuery = db.select({
      projectId: s.projectBudgets.projectId,
      budgetMinor: s.projectBudgets.budgetMinor,
      ratePerPointMinor: s.projectBudgets.ratePerPointMinor,
      note: s.projectBudgets.note,
    }).from(s.projectBudgets);
    const budgetsQuery = projectId
      ? budgetQuery.where(eq(s.projectBudgets.projectId, projectId))
      : budgetQuery.limit(50);

    const costQuery = db.select({
      id: s.financeEntries.id,
      projectId: s.financeEntries.projectId,
      category: s.financeEntries.category,
      description: s.financeEntries.description,
      amountMinor: s.financeEntries.amountMinor,
      incurredOn: s.financeEntries.incurredOn,
    }).from(s.financeEntries);
    const costsQuery = (projectId ? costQuery.where(eq(s.financeEntries.projectId, projectId)) : costQuery)
      .orderBy(desc(s.financeEntries.incurredOn))
      .limit(30);

    const revenueQuery = db.select({
      id: s.revenueEntries.id,
      projectId: s.revenueEntries.projectId,
      stream: s.revenueEntries.stream,
      description: s.revenueEntries.description,
      amountMinor: s.revenueEntries.amountMinor,
      recognisedOn: s.revenueEntries.recognisedOn,
    }).from(s.revenueEntries);
    const revenuesQuery = (projectId ? revenueQuery.where(eq(s.revenueEntries.projectId, projectId)) : revenueQuery)
      .orderBy(desc(s.revenueEntries.recognisedOn))
      .limit(30);

    const [budgets, costs, revenues] = await Promise.all([budgetsQuery, costsQuery, revenuesQuery]);
    return { budgets, costs, revenues };
  },
};

/** RIMORA's conflict update intentionally leaves the stored currency unchanged, as before. */
export const rimoraFinanceBudgetWriter = {
  async upsert(row: BudgetRow): Promise<void> {
    await db.insert(s.projectBudgets).values(row).onConflictDoUpdate({
      target: s.projectBudgets.projectId,
      set: {
        budgetMinor: row.budgetMinor,
        ratePerPointMinor: row.ratePerPointMinor,
        note: row.note,
        updatedById: row.updatedById,
        updatedAt: row.updatedAt,
      },
    });
  },
};

/** RIMORA ledger persistence is insert-only; corrections remain separate adjustment rows. */
export const rimoraFinanceLedgerWriter = {
  async appendCost(row: CostRow): Promise<{ id: number }> {
    const [inserted] = await db.insert(s.financeEntries).values({
      projectId: row.projectId,
      category: row.category as FinanceCategory,
      description: row.description,
      amountMinor: row.amountMinor,
      incurredOn: row.incurredOn,
      createdById: row.createdById,
      createdByName: row.createdByName,
    }).returning({ id: s.financeEntries.id });
    return inserted;
  },

  async appendRevenue(row: RevenueRow): Promise<{ id: number }> {
    const [inserted] = await db.insert(s.revenueEntries).values({
      projectId: row.projectId,
      stream: row.stream as RevenueStream,
      description: row.description,
      amountMinor: row.amountMinor,
      recognisedOn: row.recognisedOn,
      createdById: row.createdById,
      createdByName: row.createdByName,
    }).returning({ id: s.revenueEntries.id });
    return inserted;
  },
};
