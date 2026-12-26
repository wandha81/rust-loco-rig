/**
 * Design B trace-span gate (owner-approved plan amendment: a `src/platform/config`
 * module hosts the exact-literal flag read so the live `envReads` / `flagModules`
 * ratchet ceilings stay unchanged — this directory is excluded from the envReads
 * count and the file is neither `env.ts` nor `*flags.ts`).
 *
 * Flag off (the default): no span session, no repository construction, no ALS
 * store, no correlation-link work. Only the exact literal `"true"` enables it.
 * Read per invocation on purpose: the gate must stay observable per request.
 */
export function aiTraceSpansEnabled(): boolean {
  return process.env.AI_TRACE_SPANS_ENABLED === "true";
}
