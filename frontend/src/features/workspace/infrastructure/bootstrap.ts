import "server-only";
import { ensureSeed } from "./demo-seed";
import { ensureFinanceSeed, ensureForecastSeed } from "@/features/finance/server/seed-actions";
import { ensureSkillDefinitions, ensureContextSeed } from "@/features/knowledge/server/seed-actions";
import { ensureProjectLifecycle, ensureSprintHistory } from "@/features/projects/server/seed-actions";

let bootstrapPromise: Promise<void> | null = null;

/**
 * Idempotent workspace initialization (moved from `platform/db/bootstrap` in
 * WP7 slice 7e: the orchestration is product composition, so it lives with the
 * workspace feature that already binds the boot sequence).
 *
 * Runs the demo seed (if enabled), then all backfills (project lifecycle,
 * skill definitions, context documents, sprint history, finance and forecast
 * seeds) outside the hot request-local read path. Concurrent calls coalesce
 * onto the same single-flight promise; a failed bootstrap resets the memo so
 * subsequent requests can retry cleanly.
 */
export async function bootstrapWorkspace(): Promise<void> {
  if (!bootstrapPromise) {
    bootstrapPromise = (async () => {
      await ensureSeed();
      await Promise.all([
        ensureProjectLifecycle(),
        ensureSkillDefinitions(),
        ensureContextSeed(),
        ensureSprintHistory(),
        ensureFinanceSeed(),
        ensureForecastSeed(),
      ]);
    })().catch((error) => {
      bootstrapPromise = null;
      throw error;
    });
  }
  return bootstrapPromise;
}

/** Resets the bootstrap memo. Useful in tests and after clean-mode transitions. */
export function resetBootstrapMemo(): void {
  bootstrapPromise = null;
}

/** The workspace feature's infrastructure binding for the platform boot sequence. */
export const workspaceBootstrapRepository = {
  start: bootstrapWorkspace,
};
