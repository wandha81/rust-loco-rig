/**
 * AI provider transport configuration, following the `vfs.ts` pattern: the value is
 * read here, once per call, so feature code never touches `process.env` for the
 * provider transport (and these reads stay outside the env-read ratchet).
 *
 * The deadline caps every provider request — chat, delegation kickoff, unified graph
 * phases, tool model calls (text) and the media adapter (images). Default is the
 * historical 30 s ceiling; raise it for slow local providers (e.g. Ollama on modest
 * hardware) with `AI_PROVIDER_TIMEOUT_MS`. Read per invocation on purpose: the value
 * must stay observable without a restart.
 */
export function aiProviderTimeoutMs(): number {
  const raw = process.env.AI_PROVIDER_TIMEOUT_MS;
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  // Bound the knob: at least 1 s, at most 10 min; anything else is the default.
  return Number.isFinite(parsed) && parsed >= 1_000 && parsed <= 600_000 ? parsed : 30_000;
}

/**
 * Per-child wall-clock budget for a delegation fan-out (`delegate_plan`, meeting and phase
 * artifact dispatchers): how long the dispatcher *waits* for one child before abandoning it
 * (the provider request itself is not cancelled — plan P-13).
 *
 * Default 45000 ms — the historical exact-literal bound the tests assert via `CHILD_TIMEOUT_MS`.
 * The effective value is never below `AI_PROVIDER_TIMEOUT_MS + 5 s`, so a slow provider is
 * first observed as a transport timeout in `ai_calls` and this backstop only catches a hung
 * call; raising the transport deadline raises the floor with it. Read per invocation on purpose.
 */
export function aiChildTimeoutMs(): number {
  const floor = aiProviderTimeoutMs() + 5_000;
  const raw = process.env.AI_CHILD_TIMEOUT_MS;
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  const configured = Number.isFinite(parsed) && parsed >= 1_000 && parsed <= 600_000 ? parsed : 45_000;
  return Math.max(configured, floor);
}

/** How the local context-prep interceptor is configured; read per call like every knob here. */
export interface ContextPrepConfig {
  enabled: boolean;
  /** Full OpenAI-compatible chat-completions URL of the local prep model; empty = unconfigured. */
  endpoint: string;
  model: string;
  apiKey: string | null;
  /** Only systems whose records section reaches this size are digested. */
  minChars: number;
  /** Fail-open deadline for the prep call itself; a breach sends the original context. */
  timeoutMs: number;
}

export function contextPrepConfig(): ContextPrepConfig {
  const rawMin = process.env.CONTEXT_PREP_MIN_CHARS;
  const parsedMin = rawMin ? Number.parseInt(rawMin, 10) : Number.NaN;
  const rawTimeout = process.env.CONTEXT_PREP_TIMEOUT_MS;
  const parsedTimeout = rawTimeout ? Number.parseInt(rawTimeout, 10) : Number.NaN;
  return {
    enabled: process.env.CONTEXT_PREP_ENABLED === "true",
    endpoint: (process.env.CONTEXT_PREP_ENDPOINT ?? "").trim(),
    model: (process.env.CONTEXT_PREP_MODEL ?? "").trim(),
    apiKey: (process.env.CONTEXT_PREP_API_KEY ?? "").trim() || null,
    minChars: Number.isFinite(parsedMin) && parsedMin >= 2_000 && parsedMin <= 100_000 ? parsedMin : 16_000,
    timeoutMs: Number.isFinite(parsedTimeout) && parsedTimeout >= 1_000 && parsedTimeout <= 600_000 ? parsedTimeout : 20_000,
  };
}
