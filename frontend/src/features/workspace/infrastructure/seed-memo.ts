import { resetContextsMemo } from "@/features/knowledge/server/seed-actions";
import { resetSprintsMemo } from "@/features/projects/server/seed-actions";
import { resetFinanceMemo, resetForecastMemo } from "@/features/finance/server/seed-actions";
import { resetDemoSeedMemo } from "./demo-seed";
import { resetDepartmentBackfillMemo } from "./department-backfill";

/**
 * Aggregated seed-memo reset (WP7 slices 7e/7f): clears every per-process
 * seed promise after an explicit enterprise-mode transition. Each
 * feature-owned seed resets through its own module or `server/seed-actions`
 * seam; clean-start consumes this via the workspace seam.
 */
export function resetSeedMemo(): void {
  resetDemoSeedMemo();
  resetDepartmentBackfillMemo();
  resetContextsMemo();
  resetSprintsMemo();
  resetFinanceMemo();
  resetForecastMemo();
}
