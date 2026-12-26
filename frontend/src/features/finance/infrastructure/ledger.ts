import "server-only";
import {db} from "@/platform/db/client";
import { financeEntries, projectBudgets, revenueEntries } from "@/platform/db/schema/index";
import type { BudgetRow } from "../application/budget";
import type { CostRow, RevenueRow } from "../application/ledger";

/** One budget row per project: the insert becomes an update on the unique project key. */
export const budgetRepository = {
  async upsert(row: BudgetRow): Promise<void> {
    await db
      .insert(projectBudgets)
      .values({
        projectId: row.projectId,
        budgetMinor: row.budgetMinor,
        ratePerPointMinor: row.ratePerPointMinor,
        currency: row.currency,
        note: row.note,
        updatedById: row.updatedById,
        updatedAt: row.updatedAt,
      })
      .onConflictDoUpdate({
        target: projectBudgets.projectId,
        set: {
          budgetMinor: row.budgetMinor,
          ratePerPointMinor: row.ratePerPointMinor,
          currency: row.currency,
          note: row.note,
          updatedById: row.updatedById,
          updatedAt: row.updatedAt,
        },
      });
  },
};

/** The ledger is append-only: rows are inserted and never updated or deleted here. */
export const ledgerRepository = {
  async appendCost(row: CostRow): Promise<{ id: number }> {
    const [inserted] = await db
      .insert(financeEntries)
      .values({
        projectId: row.projectId,
        category: row.category,
        description: row.description,
        amountMinor: row.amountMinor,
        incurredOn: row.incurredOn,
        createdById: row.createdById,
        createdByName: row.createdByName,
      })
      .returning({ id: financeEntries.id });
    return inserted;
  },

  async appendRevenue(row: RevenueRow): Promise<{ id: number }> {
    const [inserted] = await db
      .insert(revenueEntries)
      .values({
        projectId: row.projectId,
        stream: row.stream,
        description: row.description,
        amountMinor: row.amountMinor,
        recognisedOn: row.recognisedOn,
        createdById: row.createdById,
        createdByName: row.createdByName,
      })
      .returning({ id: revenueEntries.id });
    return inserted;
  },
};
