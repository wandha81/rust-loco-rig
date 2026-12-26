import type { ActionResult } from "@/shared/result";
import type { FinanceActor, WorkspaceProjects } from "./budget";

/** One cost row. Corrections are appended as `adjustment` rows, never written over this one. */
export interface CostValues {
  projectId: number;
  category: string;
  description: string;
  amountMinor: number;
  incurredOn: string;
}

/** One recognised revenue row; the same append-only rule applies. */
export interface RevenueValues {
  projectId: number;
  stream: string;
  description: string;
  amountMinor: number;
  recognisedOn: string;
}

export interface LedgerRow {
  projectId: number;
  description: string;
  amountMinor: number;
  createdById: number | null;
  createdByName: string;
}

export interface CostRow extends LedgerRow {
  category: string;
  incurredOn: string;
}

export interface RevenueRow extends LedgerRow {
  stream: string;
  recognisedOn: string;
}

export interface LedgerWriteDeps {
  appendCost(row: CostRow): Promise<{ id: number }>;
  appendRevenue(row: RevenueRow): Promise<{ id: number }>;
}

export interface LedgerDeps<W extends WorkspaceProjects> extends LedgerWriteDeps {
  currentView(): Promise<string>;
  /** Budgets and costs share one write gate. */
  canWriteCost(view: string): boolean;
  /** Recording revenue actuals is deliberately narrower than writing budgets. */
  canWriteRevenue(view: string): boolean;
  workspace(): Promise<W>;
  actorFor(workspace: W, view: string): FinanceActor | null;
}

/**
 * Shared append operations for human and RIMORA entrypoints. Callers enforce their own
 * authority and project checks first; rows are immutable ledger events, never replacements.
 */
export async function appendCostEntryForActor(
  values: CostValues,
  actor: FinanceActor | null,
  deps: Pick<LedgerWriteDeps, "appendCost">,
): Promise<{ id: number }> {
  return deps.appendCost({
    projectId: values.projectId,
    category: values.category,
    description: values.description,
    amountMinor: values.amountMinor,
    incurredOn: values.incurredOn,
    createdById: actor?.id ?? null,
    createdByName: actor?.name ?? "",
  });
}

export async function appendRevenueEntryForActor(
  values: RevenueValues,
  actor: FinanceActor | null,
  deps: Pick<LedgerWriteDeps, "appendRevenue">,
): Promise<{ id: number }> {
  return deps.appendRevenue({
    projectId: values.projectId,
    stream: values.stream,
    description: values.description,
    amountMinor: values.amountMinor,
    recognisedOn: values.recognisedOn,
    createdById: actor?.id ?? null,
    createdByName: actor?.name ?? "",
  });
}

export const COST_WRITE_REFUSAL = "Only the CEO, CFO or CTO can add a cost entry.";
export const REVENUE_WRITE_REFUSAL = "Only the CEO or the CFO can record revenue actuals.";
export const PROJECT_GONE_REFUSAL = "That project is no longer on the board.";

const actorOf = <W extends WorkspaceProjects>(workspace: W, view: string, deps: LedgerDeps<W>): FinanceActor | null =>
  deps.actorFor(workspace, view);

/** Appends one cost row for a project that is still on the board. */
export async function appendCostEntry<W extends WorkspaceProjects>(
  values: CostValues,
  deps: LedgerDeps<W>,
): Promise<ActionResult<{ id: number }>> {
  const view = await deps.currentView();
  if (!deps.canWriteCost(view)) return { ok: false, error: COST_WRITE_REFUSAL };

  const workspace = await deps.workspace();
  if (!workspace.projects.some((entry) => entry.id === values.projectId)) {
    return { ok: false, error: PROJECT_GONE_REFUSAL, fields: { projectId: "Choose a project." } };
  }

  const actor = actorOf(workspace, view, deps);
  const row = await appendCostEntryForActor(values, actor, deps);
  return { ok: true, data: { id: row.id } };
}

/** Appends one revenue row. The CTO may read and cost the portfolio but not write this ledger. */
export async function appendRevenueEntry<W extends WorkspaceProjects>(
  values: RevenueValues,
  deps: LedgerDeps<W>,
): Promise<ActionResult<{ id: number }>> {
  const view = await deps.currentView();
  if (!deps.canWriteRevenue(view)) return { ok: false, error: REVENUE_WRITE_REFUSAL };

  const workspace = await deps.workspace();
  if (!workspace.projects.some((entry) => entry.id === values.projectId)) {
    return { ok: false, error: PROJECT_GONE_REFUSAL, fields: { projectId: "Choose a project." } };
  }

  const actor = actorOf(workspace, view, deps);
  const row = await appendRevenueEntryForActor(values, actor, deps);
  return { ok: true, data: { id: row.id } };
}
