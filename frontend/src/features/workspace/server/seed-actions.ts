import "server-only";

/**
 * Cross-feature seam for workspace seed composition (WP7 slices 7e/7f):
 * the demo-seed and department-backfill entry points, plus the aggregated
 * memo reset consumed by clean-start after an enterprise-mode transition.
 * Implementations stay in `infrastructure/`.
 */
export { ensureSeed } from "../infrastructure/demo-seed";
export { ensureDepartmentBackfill } from "../infrastructure/department-backfill";
export { resetSeedMemo } from "../infrastructure/seed-memo";
