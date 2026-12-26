import "server-only";
import { defineTool } from "@/ai/tools/define-tool";
import { withAuthorization } from "./authorization";
import { eraseRegisteredTool, type RegisteredTool, type RegisteredToolEntry, type ToolExecutionContext } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { isRimoraFinanceWriteRank, type BudgetSetInput, type FinanceEntryAddInput } from "@/features/finance";
import { requireRimoraRanks as requireRanks, isRimoraHigherManagementRank } from "@/features/tooling";
import { Rank } from "@/shared/rank";;
import { financeSummaryInput, financeBudgetSetInput, financeEntryAddInput, projectFinanceWire } from "./finance-input";

const HIGHER_MGMT_RANKS: Pick<ReadonlySet<Rank>, "has"> = { has: isRimoraHigherManagementRank };
const FINANCE_WRITE_RANKS: Pick<ReadonlySet<Rank>, "has"> = { has: isRimoraFinanceWriteRank };

/**
 * Finance owns the ledger operations, bound by the orchestrator into the
 * execution context (WP3 slice 3j) — this adapter must not import feature
 * infrastructure. Fail closed when unbound.
 */
function financeServices(context: ToolExecutionContext) {
  const services = context.services?.finance;
  if (!services) {
    throw new ToolExecutionError("internal", "Finance operations are unavailable in this execution context.");
  }
  return services;
}

/* ==========================================================================
 * F. Finance (Budgets & Append-Only Ledgers)
 * ========================================================================== */

const rimoraFinanceSummary: RegisteredTool<{ projectId?: number }, {
  currency: string;
  budgets: Array<{ projectId: number; budgetMinor: number; ratePerPointMinor: number; note: string }>;
  costEntries: Array<{ id: number; projectId: number; category: string; description: string; amountMinor: number; incurredOn: string }>;
  revenueEntries: Array<{ id: number; projectId: number; stream: string; description: string; amountMinor: number; recognisedOn: string }>;
}> = defineTool({
  name: "rimora.finance.summary",
  version: 1,
  description: "Read project budgets and recent append-only cost/revenue ledger entries (integer IDR).",
  capability: "rimora",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: financeSummaryInput,
  projectWireSchema: projectFinanceWire,
  async execute(args, context) {
    return await financeServices(context).readSummary(args, context.principal);
  },
});

const rimoraFinanceBudgetSet: RegisteredTool<BudgetSetInput, { projectId: number; budgetMinor: number; ratePerPointMinor: number; currency: string }> = defineTool({
  name: "rimora.finance.budget_set",
  version: 1,
  description: "Set or update a project's approved IDR budget and story-point labour rate (CEO/CFO/CTO).",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: financeBudgetSetInput,
  projectWireSchema: projectFinanceWire,
  async execute(args, context) {
    return await financeServices(context).setBudget(args, context.principal);
  },
});

const rimoraFinanceEntryAdd: RegisteredTool<FinanceEntryAddInput, { id: number; kind: "cost" | "revenue"; projectId: number; amountMinor: number }> = defineTool({
  name: "rimora.finance.entry_add",
  version: 1,
  description: "Append a cost or revenue ledger entry (append-only, whole IDR minor units).",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: financeEntryAddInput,
  projectWireSchema: projectFinanceWire,
  async execute(args, context) {
    return await financeServices(context).addEntry(args, context.principal);
  },
});

export const RIMORA_FINANCE_TOOLS: readonly RegisteredToolEntry[] = [
  eraseRegisteredTool(withAuthorization(rimoraFinanceSummary, {
    precheck: (agent) => requireRanks(agent, HIGHER_MGMT_RANKS, "Only higher management (GM and above) may read financial summaries."),
  })),
  eraseRegisteredTool(withAuthorization(rimoraFinanceBudgetSet, {
    precheck: (agent) => requireRanks(agent, FINANCE_WRITE_RANKS, "Only CEO, CFO, or CTO bots may set project budgets."),
  })),
  eraseRegisteredTool(withAuthorization(rimoraFinanceEntryAdd, {
    precheck: (agent) => requireRanks(agent, FINANCE_WRITE_RANKS, "Only CEO, CFO, or CTO bots may record ledger entries."),
  })),
];
