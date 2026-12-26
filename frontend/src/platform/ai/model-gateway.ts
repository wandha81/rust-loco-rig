import { createHash } from "node:crypto";

/**
 * Model Gateway hardening of the existing `callProvider` boundary (ADR-0030 D4,
 * adapted). This is NOT a new provider path: `callProvider` / `callProviderTurn`
 * remain the only functions that talk to providers and write `ai_calls`. The gateway
 * is a pre/post transform layer applied inside that boundary when opted in
 * (`options.gateway` or `MODEL_GATEWAY_ENABLED=true`):
 *
 * 1. PII redaction — deterministic regex cascade (the ADR's "local SLM" tier is future
 *    work; there is no SLM in this repo). Matches become surrogate tokens held in a
 *    per-call vault; the response is rehydrated before it returns, so content the
 *    provider sees never contains the matched PII, and spans/recorded bodies carry
 *    only hashes and counts (D8).
 * 2. Prompt compression — bounded middle-truncation for oversized system/turn text.
 * 3. Hashing — `rimora.prompt_hash` / `rimora.response_hash` over the ORIGINAL text.
 *
 * Routing/fallback/cache from the ADR diagram are deliberately not implemented here:
 * `callProvider`'s documented contract is one attempt, recorded honestly, with the
 * local deterministic fallback owned by callers. A gateway that silently retried or
 * rerouted would break that audit contract.
 */

export interface ModelGatewayContext {
  /** Governance phase, e.g. "PH04" (rimora.phase). */
  phase?: string;
  /** Graph node id, e.g. "PH04-S4BLD" (rimora.node). */
  node?: string;
  tenantId?: string;
  workflowId?: string;
  threadId?: string;
  delegationRunId?: string;
  /** Force the gateway for this call even when the global flag is off. */
  enabled?: boolean;
  /** Per-text char budget for compression; default 12000. */
  maxCharsPerText?: number;
}

export interface GatewayTransform {
  system: string;
  turns: Array<{ role: "user" | "assistant"; content: string }>;
  promptHash: string;
  piiEntityCount: number;
  compressed: boolean;
  vault: Map<string, string>;
}

const REDACTIONS: Array<{ kind: string; pattern: RegExp }> = [
  { kind: "SECRET", pattern: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}\b/g },
  { kind: "SECRET", pattern: /\bBearer\s+[A-Za-z0-9._-]{16,}\b/g },
  { kind: "EMAIL", pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { kind: "CARD", pattern: /\b(?:\d[ -]?){13,19}\b/g },
  { kind: "PHONE", pattern: /(?:\+\d{1,3}[ -]?)?\(?\d{2,4}\)?(?:[ -]\d{2,4}){2,}\b/g },
  { kind: "NIK", pattern: /\b\d{16}\b/g },
];

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Redact one text, recording surrogate -> original in the vault. Returns transformed text. */
export function redactText(text: string, vault: Map<string, string>): { text: string; entities: number } {
  let entities = 0;
  const counters = new Map<string, number>([...vault.keys()].map((key) => {
    const match = /^⟦RIMORA_([A-Z]+)_(\d+)⟧$/.exec(key);
    return match ? [match[1], Number(match[2])] : ["", 0];
  }).filter(([kind]) => kind) as Array<[string, number]>);

  let out = text;
  for (const { kind, pattern } of REDACTIONS) {
    out = out.replace(pattern, (match: string) => {
      // Card pattern also matches bare long numbers that survived earlier passes;
      // keep the vault surrogate stable per (kind, value) within the call.
      const existing = [...vault.entries()].find(([, original]) => original === match && match.length >= 8);
      if (existing) return existing[0];
      const next = (counters.get(kind) ?? 0) + 1;
      counters.set(kind, next);
      const surrogate = `⟦RIMORA_${kind}_${next}⟧`;
      vault.set(surrogate, match);
      entities += 1;
      return surrogate;
    });
  }
  return { text: out, entities };
}

/** Restore surrogates in a provider response. Unknown surrogates pass through untouched. */
export function rehydrateText(text: string, vault: Map<string, string>): string {
  let out = text;
  for (const [surrogate, original] of vault) out = out.split(surrogate).join(original);
  return out;
}

/** Middle-truncation compression: keep head+tail, mark the elision (never silent). */
export function compressText(text: string, maxChars: number): { text: string; compressed: boolean } {
  if (!Number.isSafeInteger(maxChars) || maxChars < 200 || text.length <= maxChars) return { text, compressed: false };
  const head = Math.floor(maxChars * 0.6);
  const tail = maxChars - head;
  return { text: `${text.slice(0, head)}\n[…RIMORA_PROMPT_COMPRESSION:${text.length - head - tail} chars elided…]\n${text.slice(-tail)}`, compressed: true };
}

/** Apply redaction+compression to system+turns; returns the payload the provider must see. */
export function applyModelGateway(input: {
  system: string;
  turns: Array<{ role: "user" | "assistant"; content: string }>;
  gateway?: ModelGatewayContext;
}): GatewayTransform {
  const vault = new Map<string, string>();
  const maxChars = input.gateway?.maxCharsPerText ?? 12_000;
  const original = JSON.stringify({ system: input.system, turns: input.turns });
  let entities = 0;
  let compressed = false;

  const transform = (raw: string): string => {
    const redacted = redactText(raw, vault);
    entities += redacted.entities;
    const squeezed = compressText(redacted.text, maxChars);
    if (squeezed.compressed) compressed = true;
    return squeezed.text;
  };

  return {
    system: transform(input.system),
    turns: input.turns.map((turn) => ({ role: turn.role, content: transform(turn.content) })),
    promptHash: sha256(original),
    piiEntityCount: entities,
    compressed,
    vault,
  };
}

export function responseHashOf(text: string): string {
  return sha256(text);
}

import { modelGatewayEnabled } from "@/platform/config/observability";
import { RIMORA_TENANT_ID } from "@/platform/config/observability";

/** Gateway is on per-call when context is supplied (enabled !== false) or the global flag is exactly "true". */
export function modelGatewayActive(gateway: ModelGatewayContext | undefined): boolean {
  if (gateway) return gateway.enabled !== false;
  return modelGatewayEnabled();
}

export function gatewaySpanAttributes(input: {
  gateway?: ModelGatewayContext;
  modelId: string;
  promptHash: string;
  piiEntityCount: number;
  compressed: boolean;
  delegationRunId?: string | null;
}): Record<string, string | number | boolean> {
  const gateway = input.gateway ?? {};
  const attrs: Record<string, string | number | boolean> = {
    "gen_ai.request.model": input.modelId,
    "rimora.prompt_hash": input.promptHash,
    "rimora.pii_redacted": input.piiEntityCount > 0,
    "rimora.pii_entity_count": input.piiEntityCount,
    "rimora.tenant_id": gateway.tenantId ?? RIMORA_TENANT_ID,
  };
  if (gateway.phase) attrs["rimora.phase"] = gateway.phase;
  if (gateway.node) attrs["rimora.node"] = gateway.node;
  if (gateway.workflowId) attrs["rimora.workflow_id"] = gateway.workflowId;
  if (gateway.threadId) attrs["rimora.thread_id"] = gateway.threadId;
  const runId = gateway.delegationRunId ?? input.delegationRunId;
  if (runId) attrs["rimora.delegation_run_id"] = runId;
  void input.compressed;
  return attrs;
}
