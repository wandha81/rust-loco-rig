/**
 * Initialize the workspace once when the Next.js Node server starts.
 *
 * Edge workers must not open the local SQLite database; the Node runtime owns the
 * process-local bootstrap memo and all database-backed seed/backfill initialization.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  // N3.4 (CR §11.7): warn-only check of the environment against the typed schema. It never
  // stops boot; it names misconfigured flags, malformed numbers/URLs and likely typos.
  const { validateEnv } = await import("@/platform/config/env-validate");
  const { createLogger } = await import("@/platform/logging/logger");
  const envLog = createLogger("config.env");
  for (const issue of validateEnv(process.env)) {
    envLog.warn("env.invalid", { name: issue.name, code: issue.code, message: issue.message });
  }

  // D1/D2 (ADR-0030): register the single OTel provider before anything emits spans.
  // Flag off (default) => no SDK constructed, no exporter, behaviour unchanged.
  const { rimoraOtelEnabled } = await import("@/platform/config/observability");
  if (rimoraOtelEnabled()) {
    const { registerRimoraOtel } = await import("@/features/telemetry/infrastructure/provider");
    registerRimoraOtel();
  }

  const { bootstrapWorkspaceAtServerStart } = await import("@/features/workspace/server/bootstrap");
  await bootstrapWorkspaceAtServerStart();
}
