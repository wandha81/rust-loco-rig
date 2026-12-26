import type { ActionResult } from "@/shared/result";
import type { FinanceActor, WorkspaceProjects } from "./budget";

export type PromotionOutcome = { ok: true; financeEntryId: number } | { ok: false; code: string };

export interface CostPromotionDeps<W extends WorkspaceProjects> {
  currentView(): Promise<string>;
  /** The existing `financeAccess(view).canWrite` gate, verified before the core runs. */
  canWrite(view: string): boolean;
  workspace(): Promise<W>;
  actorFor(workspace: W, view: string): FinanceActor | null;
  promote(input: {
    postingKey: string;
    actorName: string;
    actorId: number | null;
    financeWriteAllowed: boolean;
  }): Promise<PromotionOutcome>;
}

export const PROMOTION_REFUSAL = "This account cannot write the finance ledger.";

/** The core's refusal codes mapped to their published messages, unchanged. */
export const PROMOTION_MESSAGES: Readonly<Record<string, string>> = {
  disabled: "Model cost governance is not enabled.",
  forbidden: "This account cannot write the finance ledger.",
  not_found: "That cost posting does not exist.",
  no_project: "This posting has no project scope, so it cannot enter the project ledger.",
  already_promoted: "This cost posting has already been promoted.",
};

/**
 * Promotes one agent cost posting into the project ledger. Promotion is idempotent through the
 * existing marker row, and the finance gate is re-read here before the core runs; the core
 * repeats it as defence in depth. The actor is the bot the finance lens speaks as.
 */
export async function promoteCostPosting<W extends WorkspaceProjects>(
  values: { postingKey: string },
  deps: CostPromotionDeps<W>,
): Promise<ActionResult<{ financeEntryId: number }>> {
  const view = await deps.currentView();
  if (!deps.canWrite(view)) return { ok: false, error: PROMOTION_REFUSAL };

  const workspace = await deps.workspace();
  const actor = deps.actorFor(workspace, view);
  const result = await deps.promote({
    postingKey: values.postingKey,
    actorName: actor?.name ?? "staff",
    actorId: actor?.id ?? null,
    financeWriteAllowed: true,
  });
  if (!result.ok) return { ok: false, error: PROMOTION_MESSAGES[result.code] };
  return { ok: true, data: { financeEntryId: result.financeEntryId } };
}
