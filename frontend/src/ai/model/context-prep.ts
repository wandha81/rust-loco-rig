import "server-only";
import { contextPrepConfig } from "@/platform/config/ai";
import { postJson } from "@/platform/ai/provider-transport";

/**
 * The local context-prep interceptor: an optional middleware step that runs between the
 * prompt builders and the provider transport. A local OpenAI-compatible model digests the
 * *data* section of an oversized system prompt (records, context documents, memory, assigned
 * work) so the provider sees a dense baseline instead of the full bulk.
 *
 * Three rules make it safe to leave on:
 *  - **Instructions are structurally untouched.** The split is anchor-based: everything before
 *    the first records anchor (identity, persona, steer, skills, decision lines) is passed
 *    through byte-for-byte; only the tail after the anchor can be rewritten.
 *  - **Fail-open.** Disabled, unconfigured, under threshold, anchor-less, timeout, refused
 *    connection, non-200, empty or non-shrinking output — every path returns null and the
 *    caller sends the original context unchanged.
 *  - **Measured.** A successful prep records `prepChars` (post-prep system size) on the
 *    ai_calls row, next to the caller's `systemChars`, so /ai-calls shows the reduction.
 *
 * The prep call itself never routes through the gateway or this module (plain `postJson`),
 * so it cannot recurse, and it never writes an ai_calls row: it is middleware, not a chat.
 */

/**
 * First lines of the data sections every prompt builder emits, in construction order.
 * Identity and instruction layers always precede one of these; the dispatch/meeting system
 * prompts contain none of them and are therefore never eligible for prep.
 */
const DATA_ANCHORS = [
  "CONVERSATION MEMORY (context only):",
  "SHARED AND RANK-SCOPED CONTEXT (Markdown, authoritative):",
  "RELEVANT WORKSPACE RECORDS:",
  "ASSIGNED OPEN WORK (read-only records):",
];

/** The prep model's own instructions: rewrite data, never invent, output no preamble. */
const PREP_INSTRUCTIONS =
  "You prepare context for RIMORA's assistant. You receive the records section of a system " +
  "prompt: workspace records, context documents, conversation memory and assigned work. " +
  "Rewrite it as a dense digest that preserves EVERY concrete fact — names, numbers, dates, " +
  "statuses, codes, document titles, list entries and their relationships — while removing " +
  "repetition, filler prose and padding. Never invent, reinterpret or drop a fact. Keep " +
  "Markdown headings and list structure where they carry meaning. Begin your output with the " +
  "first line of the input, unchanged, and output only the rewritten section: no preamble, " +
  "no commentary, no closing notes.";

/** The records tail of a system prompt, or null when no builder anchor is present. */
export function splitAtDataAnchor(system: string): { head: string; data: string } | null {
  let earliest = -1;
  for (const anchor of DATA_ANCHORS) {
    const at = system.indexOf(anchor);
    if (at >= 0 && (earliest < 0 || at < earliest)) earliest = at;
  }
  return earliest < 0 ? null : { head: system.slice(0, earliest), data: system.slice(earliest) };
}

export interface PreparedSystem {
  /** head (verbatim) + digest, ready for the gateway transform and the wire. */
  system: string;
  /** Post-prep system size, recorded as promptComponents.prepChars. */
  prepChars: number;
  /** Pre-prep size, for the span attribute. */
  originalChars: number;
}

function extractDigest(json: unknown): string | null {
  const choices = (json as { choices?: Array<{ message?: { content?: unknown } }> } | undefined)?.choices;
  const content = choices?.[0]?.message?.content;
  return typeof content === "string" && content.trim() ? content.trim() : null;
}

/**
 * Digest the data section of `system` with the local prep model, or return null (caller
 * sends the original). Never throws — a failed prep must not fail the chat.
 */
export async function prepareSystemPrompt(system: string, signal?: AbortSignal): Promise<PreparedSystem | null> {
  try {
    const config = contextPrepConfig();
    if (!config.enabled || !config.endpoint || !config.model) return null;
    const split = splitAtDataAnchor(system);
    if (!split || split.data.length < config.minChars) return null;
    // Prep is bounded by its own deadline and by the caller's abort, whichever comes first.
    const deadline = signal
      ? AbortSignal.any([AbortSignal.timeout(config.timeoutMs), signal])
      : AbortSignal.timeout(config.timeoutMs);
    const response = await postJson(
      config.endpoint,
      config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {},
      {
        model: config.model,
        messages: [
          { role: "system", content: PREP_INSTRUCTIONS },
          { role: "user", content: split.data },
        ],
        temperature: 0,
      },
      deadline,
    );
    const digest = extractDigest(response.json);
    // No usable or non-shrinking output: fail open to the original context.
    if (!digest || digest.length >= split.data.length) return null;
    const prepped = `${split.head}${digest}`;
    return { system: prepped, prepChars: prepped.length, originalChars: system.length };
  } catch {
    return null;
  }
}
