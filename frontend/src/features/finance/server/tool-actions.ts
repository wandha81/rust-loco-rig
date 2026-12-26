import "server-only";

/**
 * Cross-feature seam for finance tool operations (the tooling service
 * bindings consume them here); implementations stay in `infrastructure/`.
 */

export {
  addRimoraFinanceEntry,
  readRimoraFinanceSummary,
  setRimoraFinanceBudget,
} from "../infrastructure/rimora-finance-operations";
