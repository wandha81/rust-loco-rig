import "server-only";
import { FINANCE_CURRENCY } from "../domain/finance";
import { FINANCE_WRITE_RANKS, REVENUE_WRITE_RANKS, type BudgetSetInput, type FinanceEntryAddInput } from "../domain/rimora-finance-types";
import { writeProjectBudget } from "../application/budget";
import { appendCostEntryForActor, appendRevenueEntryForActor } from "../application/ledger";
import { loadRimoraFinanceSummary } from "../application/rimora-summary";
import type { ToolAuthorizationPrincipal } from "@/ai/tools/contracts";
import { assertRimoraApiEnabled, requireRimoraActiveAgent as requireActiveAgent, requireRimoraActiveProject as requireActiveProject, requireRimoraRanks as requireRanks, isRimoraHigherManagementRank } from "@/features/tooling";
import { rimoraFinanceBudgetWriter, rimoraFinanceLedgerWriter, rimoraFinanceSummaryReader } from "./rimora-finance-repository";
import type { Rank } from "@/shared/rank";

const HIGHER_MGMT_RANKS: Pick<ReadonlySet<Rank>, "has"> = { has: isRimoraHigherManagementRank };

export async function readRimoraFinanceSummary(args: { projectId?: number }, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  requireRanks(actor, HIGHER_MGMT_RANKS, "Only higher management (GM and above) may read financial summaries.");
  return loadRimoraFinanceSummary(args.projectId, rimoraFinanceSummaryReader);
}

export async function setRimoraFinanceBudget(args: BudgetSetInput, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  requireRanks(actor, FINANCE_WRITE_RANKS, "Only CEO, CFO, or CTO bots may set project budgets.");
  await requireActiveProject(args.projectId);
  return writeProjectBudget(args, actor, {
    currency: FINANCE_CURRENCY,
    now: () => new Date(),
    upsert: rimoraFinanceBudgetWriter.upsert,
  });
}

export async function addRimoraFinanceEntry(args: FinanceEntryAddInput, principal: ToolAuthorizationPrincipal): Promise<{ id: number; kind: "cost" | "revenue"; projectId: number; amountMinor: number }> {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  if (args.kind === "revenue") {
    requireRanks(actor, REVENUE_WRITE_RANKS, "Only CEO or CFO bots may record revenue entries.");
  } else {
    requireRanks(actor, FINANCE_WRITE_RANKS, "Only CEO, CFO, or CTO bots may record cost entries.");
  }
  await requireActiveProject(args.projectId);
  if (args.kind === "cost") {
    const { id } = await appendCostEntryForActor({
      projectId: args.projectId,
      category: args.categoryOrStream,
      description: args.description,
      amountMinor: args.amountMinor,
      incurredOn: args.date,
    }, actor, rimoraFinanceLedgerWriter);
    return { id, kind: "cost", projectId: args.projectId, amountMinor: args.amountMinor };
  }
  const { id } = await appendRevenueEntryForActor({
    projectId: args.projectId,
    stream: args.categoryOrStream,
    description: args.description,
    amountMinor: args.amountMinor,
    recognisedOn: args.date,
  }, actor, rimoraFinanceLedgerWriter);
  return { id, kind: "revenue", projectId: args.projectId, amountMinor: args.amountMinor };
}
