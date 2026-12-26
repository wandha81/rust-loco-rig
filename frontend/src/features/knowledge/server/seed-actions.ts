import "server-only";

/**
 * Cross-feature seam for knowledge seed/backfill (WP7 slice 7e): implementations
 * stay in `infrastructure/knowledge-seed.ts`; composition roots and other
 * features' read paths consume them here.
 */
export { ensureContextSeed, ensureSkillDefinitions, resetContextsMemo } from "../infrastructure/knowledge-seed";
