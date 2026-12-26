import type { ActionResult } from "@/shared/result";

/** The subset of the workspace this use case needs; the full DTO stays behind the port. */
export interface WorkspaceProjects {
  projects: readonly { id: number }[];
}

/** The bot a simulated viewpoint speaks as. Null when no such bot is on the roster. */
export interface FinanceActor {
  id: number;
  name: string;
}

export interface BudgetValues {
  projectId: number;
  budgetMinor: number;
  ratePerPointMinor: number;
  note: string;
}

export interface BudgetRow {
  projectId: number;
  budgetMinor: number;
  ratePerPointMinor: number;
  currency: string;
  note: string;
  updatedById: number | null;
  updatedAt: Date;
}

export interface BudgetWriteDeps {
  currency: string;
  now(): Date;
  upsert(row: BudgetRow): Promise<void>;
}

export interface BudgetWriteResult {
  projectId: number;
  budgetMinor: number;
  ratePerPointMinor: number;
  currency: string;
}

export interface BudgetDeps<W extends WorkspaceProjects> extends BudgetWriteDeps {
  currentView(): Promise<string>;
  canWrite(view: string): boolean;
  workspace(): Promise<W>;
  actorFor(workspace: W, view: string): FinanceActor | null;
}

/**
 * The common budget write shared by the human and RIMORA entrypoints. Each ingress keeps its
 * own authority and project checks; this operation receives that ingress's already-resolved
 * attribution and only builds the immutable persistence row and receipt.
 */
export async function writeProjectBudget(
  values: BudgetValues,
  actor: FinanceActor | null,
  deps: BudgetWriteDeps,
): Promise<BudgetWriteResult> {
  const currency = deps.currency;
  await deps.upsert({
    projectId: values.projectId,
    budgetMinor: values.budgetMinor,
    ratePerPointMinor: values.ratePerPointMinor,
    currency,
    note: values.note,
    updatedById: actor?.id ?? null,
    updatedAt: deps.now(),
  });
  return {
    projectId: values.projectId,
    budgetMinor: values.budgetMinor,
    ratePerPointMinor: values.ratePerPointMinor,
    currency,
  };
}

export const BUDGET_WRITE_REFUSAL = "Only the CEO, CFO or CTO can set a budget.";
export const PROJECT_GONE_REFUSAL = "That project is no longer on the board.";

/**
 * One approved budget per project: the write is an upsert keyed by project, and the actor is
 * the bot the selected viewpoint speaks as. The lens is read again here, server-side, so a
 * reader viewpoint can never write money even if the page offered the form.
 */
export async function upsertProjectBudget<W extends WorkspaceProjects>(
  values: BudgetValues,
  deps: BudgetDeps<W>,
): Promise<ActionResult<null>> {
  const view = await deps.currentView();
  if (!deps.canWrite(view)) return { ok: false, error: BUDGET_WRITE_REFUSAL };

  const workspace = await deps.workspace();
  if (!workspace.projects.some((entry) => entry.id === values.projectId)) {
    return { ok: false, error: PROJECT_GONE_REFUSAL };
  }

  const actor = deps.actorFor(workspace, view);
  await writeProjectBudget(values, actor, deps);
  return { ok: true, data: null };
}
