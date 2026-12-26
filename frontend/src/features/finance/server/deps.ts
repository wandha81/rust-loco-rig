import "server-only";
import { FINANCE_CURRENCY, canWriteRevenue, financeAccess } from "../domain/finance";
import type { FinanceView } from "../domain/types";
import type { FinanceWriteContext } from "../infrastructure/workspace";
import { costPromotionRepository } from "../infrastructure/cost";
import { budgetRepository, ledgerRepository } from "../infrastructure/ledger";
import { financeViewPreference } from "../infrastructure/view";
import { financeWorkspace } from "../infrastructure/workspace";
import { botForView } from "./actor";

// The lens and its policy stay in the shared finance module until 9b/9c own them; the
// adapters below are the only place a string from the cookie becomes that union.
const canWrite = (view: string): boolean => financeAccess(view as FinanceView).canWrite;
const actorFor = (workspace: FinanceWriteContext, view: string) => botForView(workspace, view as FinanceView);

/** The single binding for the lens, budget and ledger use cases. */
export const financeDeps = {
  currentView: financeViewPreference.read,
  workspace: financeWorkspace.load,
  canWrite,
  canWriteCost: canWrite,
  canWriteRevenue: (view: string) => canWriteRevenue(view as FinanceView),
  actorFor,
  currency: FINANCE_CURRENCY,
  now: () => new Date(),
  upsert: budgetRepository.upsert,
  appendCost: ledgerRepository.appendCost,
  appendRevenue: ledgerRepository.appendRevenue,
};

/** Promotion shares the lens, workspace and actor ports and adds its own core. */
export const costPromotionDeps = {
  currentView: financeDeps.currentView,
  canWrite,
  workspace: financeDeps.workspace,
  actorFor,
  promote: costPromotionRepository.promote,
};
