/**
 * AI-call usage extraction (extracted from `ai-call-format.ts`): provider-
 * reported token usage only — never estimated. Pure.
 */

import type { AiCallUsageSource, ProviderName } from "./ai-call-vocab";

export const PROVIDER_NAMES: readonly ProviderName[] = ["openai", "anthropic", "google", "opencode", "opencode_payg"];

export const asProvider = (value: string): ProviderName => (PROVIDER_NAMES as readonly string[]).includes(value) ? (value as ProviderName) : "openai";

/* ---------- usage normalisation ---------- */

export interface AiCallUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheCreationTokens: number | null;
  totalTokens: number | null;
  usageSource: AiCallUsageSource;
  /** The provider's own object, kept verbatim so a field native to one provider is not lost. */
  usageRaw: Record<string, unknown> | null;
  providerRequestId: string | null;
}

export const EMPTY_USAGE: AiCallUsage = {
  inputTokens: null,
  outputTokens: null,
  cacheReadTokens: null,
  cacheCreationTokens: null,
  totalTokens: null,
  usageSource: "missing",
  usageRaw: null,
  providerRequestId: null,
};

export const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** A provider count, or null. Fractions and negatives are not counts, so they are dropped. */

export function count(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value) && value >= 0 ? value : null;
}

/**
 * Normalises the token usage each provider reports, without discarding the provider's own
 * fields. Counts are only ever the provider's; when it reports nothing usable the result says
 * `missing` rather than inventing an estimate.
 *
 *   openai / opencode : usage.prompt_tokens · completion_tokens · total_tokens
 *   anthropic         : usage.input_tokens · output_tokens · cache_read_input_tokens ·
 *                       cache_creation_input_tokens
 *   google            : usageMetadata.promptTokenCount · candidatesTokenCount ·
 *                       cachedContentTokenCount · totalTokenCount
 */

export function extractUsage(provider: ProviderName | string, body: unknown): AiCallUsage {
  const json = isObject(body) ? body : {};
  const id = typeof json.id === "string" && json.id.trim() ? json.id.trim() : null;
  const providerRequestId =
    id ?? (typeof json.responseId === "string" && json.responseId.trim() ? json.responseId.trim() : null);

  let raw: Record<string, unknown> | null = null;
  let input: number | null = null;
  let output: number | null = null;
  let cacheRead: number | null = null;
  let cacheCreation: number | null = null;
  let total: number | null = null;

  if (provider === "anthropic") {
    raw = isObject(json.usage) ? json.usage : null;
    if (raw) {
      input = count(raw.input_tokens);
      output = count(raw.output_tokens);
      cacheRead = count(raw.cache_read_input_tokens);
      cacheCreation = count(raw.cache_creation_input_tokens);
      // Anthropic has no total field; a total is only stated when both halves are known.
      total = input !== null && output !== null ? input + output : null;
    }
  } else if (provider === "google") {
    raw = isObject(json.usageMetadata) ? json.usageMetadata : null;
    if (raw) {
      input = count(raw.promptTokenCount);
      output = count(raw.candidatesTokenCount);
      cacheRead = count(raw.cachedContentTokenCount);
      total = count(raw.totalTokenCount);
    }
  } else {
    raw = isObject(json.usage) ? json.usage : null;
    if (raw) {
      // OpenAI Responses uses input_tokens/output_tokens; Chat Completions uses
      // prompt_tokens/completion_tokens. Keep the same provider family telemetry path.
      input = count(raw.prompt_tokens) ?? count(raw.input_tokens);
      output = count(raw.completion_tokens) ?? count(raw.output_tokens);
      total = count(raw.total_tokens);
    }
  }

  if (input === null && output === null && cacheRead === null && cacheCreation === null && total === null) {
    return { ...EMPTY_USAGE, providerRequestId };
  }
  if (total === null && input !== null && output !== null) total = input + output;

  return {
    inputTokens: input,
    outputTokens: output,
    cacheReadTokens: cacheRead,
    cacheCreationTokens: cacheCreation,
    totalTokens: total,
    usageSource: "provider",
    usageRaw: raw,
    providerRequestId,
  };
}

/* ---------- redaction ---------- */

/** Names whose values are secrets or session material, on either side of the wire. */
