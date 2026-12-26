import { projectRimoraFinanceSummary } from "../domain/read-projection";
import type {
  RimoraFinanceBudgetSummaryRow,
  RimoraFinanceCostSummaryRow,
  RimoraFinanceRevenueSummaryRow,
  RimoraFinanceSummaryProjection,
} from "../domain/read-projection";

export interface RimoraFinanceSummaryRows {
  budgets: readonly RimoraFinanceBudgetSummaryRow[];
  costs: readonly RimoraFinanceCostSummaryRow[];
  revenues: readonly RimoraFinanceRevenueSummaryRow[];
}

/** The query adapter preserves the RIMORA tool's existing project filters and row caps. */
export interface RimoraFinanceSummaryReader {
  read(projectId?: number): Promise<RimoraFinanceSummaryRows>;
}

/** Shared application read: persistence supplies bounded rows; the domain owns the wire projection. */
export async function loadRimoraFinanceSummary(
  projectId: number | undefined,
  reader: RimoraFinanceSummaryReader,
): Promise<RimoraFinanceSummaryProjection> {
  const rows = await reader.read(projectId);
  return projectRimoraFinanceSummary(rows);
}
