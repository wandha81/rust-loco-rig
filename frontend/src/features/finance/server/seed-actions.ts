import "server-only";

/**
 * Cross-feature seam for finance seed/backfill (WP7 slice 7f): implementation
 * stays in `infrastructure/seed.ts`; composition roots consume it here.
 */
export { ensureFinanceSeed, ensureForecastSeed, resetFinanceMemo, resetForecastMemo } from "../infrastructure/seed";
