import "server-only";

/**
 * Cross-feature seam for project seed/backfill (WP7 slice 7e): implementations
 * stay in `infrastructure/lifecycle-seed.ts` / `sprint-seed.ts`; composition
 * roots and other features' read paths consume them here.
 */
export { ensureProjectLifecycle } from "../infrastructure/lifecycle-seed";
export { ensureSprintHistory, resetSprintsMemo } from "../infrastructure/sprint-seed";
