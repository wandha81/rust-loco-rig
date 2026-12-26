import "server-only";
import { asc, desc } from "drizzle-orm";
import {db} from "@/platform/db/client";
import { financeEntries, projectBudgets, revenueEntries } from "@/platform/db/schema/index";

/** Stored finance rows in the same order and with the same bounds as the former aggregate read. */
export async function readFinanceRows() {
  const [budgets, costs, revenues] = await Promise.all([
    db.select().from(projectBudgets).orderBy(asc(projectBudgets.projectId)),
    db.select().from(financeEntries)
      .orderBy(desc(financeEntries.incurredOn), desc(financeEntries.id))
      .limit(1000),
    // History only grows: seeded demo rows are included, capped at the documented bound.
    db.select().from(revenueEntries)
      .orderBy(desc(revenueEntries.recognisedOn), desc(revenueEntries.id))
      .limit(1000),
  ]);
  return { budgets, costs, revenues };
}
