import { createHash } from "node:crypto";

/**
 * Attribute vocabulary for the observability plane (ADR-0030 D3/D4/D8), adapted to the
 * repo's existing draft GenAI seam (`src/features/telemetry/infrastructure/ai-trace.ts`, semconv v1.37.0 - development).
 *
 * D8 is enforced here, in one pure function: `sanitizeSpanAttributes` is the ONLY way
 * attributes reach the SQLite span store. Prompt/response content keys are never
 * allow-listed, so they are dropped even if a caller sets them by mistake. The gateway
 * records SHA-256 hashes (`rimora.prompt_hash` / `rimora.response_hash`) instead.
 */

export const RIMORA_ATTR = Object.freeze({
  tenantId: "rimora.tenant_id",
  workflow: "rimora.workflow",
  workflowId: "rimora.workflow_id",
  phase: "rimora.phase",
  node: "rimora.node",
  agentId: "rimora.agent_id",
  threadId: "rimora.thread_id",
  delegationRunId: "rimora.delegation_run_id",
  promptHash: "rimora.prompt_hash",
  responseHash: "rimora.response_hash",
  piiRedacted: "rimora.pii_redacted",
  piiEntityCount: "rimora.pii_entity_count",
  costUsd: "rimora.cost_usd",
  costMinor: "rimora.cost_minor",
  costCurrency: "rimora.cost_currency",
  cacheHit: "rimora.cache_hit",
} as const);

export type SpanAttributeValue = string | number | boolean;

const MAX_KEY_CHARS = 120;
const MAX_STRING_CHARS = 256;
const MAX_ARRAY_ITEMS = 8;

/** Exact keys, plus the two bounded families the draft seam and D3 dual-write rely on. */
const EXACT_ALLOW = new Set<string>([
  "gen_ai.operation.name",
  "gen_ai.provider.name",
  "gen_ai.request.model",
  "gen_ai.response.finish_reasons",
  "error.type",
  "openinference.span.kind",
  "llm.model_name",
  "llm.system",
  "http.request.method",
  "http.response.status_code",
  ...Object.values(RIMORA_ATTR),
]);
const PREFIX_ALLOW = ["gen_ai.usage.", "gen_ai.agent.", "llm.token_count.", "rimora.breaker."];

function isAllowedKey(key: string): boolean {
  if (EXACT_ALLOW.has(key)) return true;
  return PREFIX_ALLOW.some((prefix) => key.startsWith(prefix));
}

function sanitizeValue(value: unknown): SpanAttributeValue | SpanAttributeValue[] | null {
  if (typeof value === "string") {
    if (/[\u0000-\u001f\u007f]/.test(value)) return null;
    return value.slice(0, MAX_STRING_CHARS);
  }
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    const out: SpanAttributeValue[] = [];
    for (const item of value.slice(0, MAX_ARRAY_ITEMS)) {
      const clean = sanitizeValue(item);
      if (typeof clean === "string" || typeof clean === "number" || typeof clean === "boolean") out.push(clean);
    }
    return out;
  }
  return null;
}

/**
 * D8 allow-list. Anything not named above — `gen_ai.prompt`, `*.input.messages`,
 * `llm.prompts`, headers, secrets, arbitrary caller attributes — is dropped.
 * Values are bounded; key count is capped so a hostile batch cannot bloat a row.
 */
export function sanitizeSpanAttributes(input: Record<string, unknown>, maxEntries = 64): Record<string, SpanAttributeValue | SpanAttributeValue[]> {
  const out: Record<string, SpanAttributeValue | SpanAttributeValue[]> = {};
  let count = 0;
  for (const [rawKey, rawValue] of Object.entries(input)) {
    if (count >= maxEntries) break;
    const key = rawKey.trim();
    if (!key || key.length > MAX_KEY_CHARS || /[\u0000-\u001f\u007f]/.test(key)) continue;
    if (!isAllowedKey(key)) continue;
    const value = sanitizeValue(rawValue);
    if (value === null) continue;
    out[key] = value;
    count += 1;
  }
  return out;
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Test seam for the D8 invariant: true when a serialized attribute bag carries content keys. */
export function attributesCarryContent(attrs: Record<string, unknown>): boolean {
  return Object.keys(attrs).some((key) => /prompt|completion|message|content|authorization|secret|password|api[_-]?key|credential/i.test(key)
    && !key.includes("prompt_hash") && !key.includes("response_hash"));
}
