import {
  applyModelGateway, gatewaySpanAttributes, modelGatewayActive, rehydrateText, responseHashOf,
  type GatewayTransform,
} from "./model-gateway";
import { randomUUID } from "node:crypto";
import { buildRequestShaping, providerHasKey } from "./request-shaping";
import { isOpenCodeProvider, resolveProviderEndpoint, splitEndpointUrl } from "./provider-endpoints";
import { classifyProviderError, ProviderCallError, postJson } from "./provider-transport";
import {
  noopStartInferenceTrace,
  type AiCallAttemptInput, type AiCallPromptComponentsInput, type AiCallRecorder,
  type InferenceTraceSession, type ModelGatewayContext, type PrepareSystemPrompt,
  type ProviderCallStatus, type ProviderCallTracing, type ProviderWorkflow, type StartInferenceTrace,
} from "./contracts";
import type { ModelApiType, ModelDTO, Provider } from "@/shared/model";

/**
 * Server-only provider layer. API keys are read from the environment here and never
 * returned to the browser; the client only ever learns whether a provider is connected
 * and which key slot names are filled, never their values.
 */
export function getConnections(): Record<Provider, boolean> {
  return {
    openai: providerHasKey("openai"),
    anthropic: providerHasKey("anthropic"),
    google: providerHasKey("google"),
    opencode: providerHasKey("opencode"),
    opencode_payg: providerHasKey("opencode_payg"),
  };
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

/** Providers expect alternating turns that start with the user. */
export function normaliseTurns(turns: ChatTurn[]): ChatTurn[] {
  const out: ChatTurn[] = [];
  for (const t of turns) {
    if (!t.content.trim()) continue;
    const last = out[out.length - 1];
    if (last && last.role === t.role) last.content += `\n\n${t.content}`;
    else out.push({ role: t.role, content: t.content });
  }
  while (out.length && out[0].role !== "user") out.shift();

  // Bound the serialized chat history independently of provider/model context windows.
  // Preserve the newest user request and recent context; older turns are summarized in chat memory.
  let budget = 6000;
  for (let i = out.length - 1; i >= 0; i--) {
    if (budget <= 0) {
      out.splice(0, i + 1);
      break;
    }
    if (out[i].content.length > budget) {
      out[i].content = out[i].content.slice(-budget);
      budget = 0;
    } else {
      budget -= out[i].content.length;
    }
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

type Json = Record<string, unknown>;
export const asObj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
export const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function responsesText(raw: unknown): string {
  const response = asObj(raw);
  if (typeof response.output_text === "string") return response.output_text;
  return asArr(response.output).flatMap((item) => asArr(asObj(item).content))
    .map((part) => asObj(part))
    .filter((part) => part.type === "output_text" && typeof part.text === "string")
    .map((part) => part.text as string)
    .join("");
}

/**
 * The model a provider call is shaped by. `callProvider` uses its API key slot, custom
 * headers and User-Agent; the provider and model id come from the same record.
 */
export interface ProviderModel {
  provider: Provider;
  modelId: string;
  baseUrl?: string;
  apiType?: ModelApiType | null;
  keySlot?: string | null;
  keySlotIndex?: number | null;
  headers?: ModelDTO["headers"];
  userAgent?: string;
}

/**
 * What the harness knows about a call beyond the prompt itself. Every field is optional so the
 * provider contract stays backward compatible; telemetry fills a gap rather than failing a call.
 */
export interface CallProviderOptions {
  defaultUserAgent?: string;
  /** Explicit opt-in only; carries no authorization or audit authority. */
  tracing?: ProviderCallTracing;
  /** Which harness path is calling. Defaults to `chat` only as a defensive fallback. */
  workflow?: ProviderWorkflow;
  /** The bot on whose behalf the call is made; null for system work. */
  actorId?: number | null;
  /** Snapshotted at write time, so a rename or a deletion cannot rewrite the record. */
  actorName?: string;
  /** Character counts per prompt layer, for the component breakdown. */
  promptComponents?: AiCallPromptComponentsInput | null;
  /** Server-generated, opaque run/task correlation for the existing telemetry columns. */
  correlation?: AiCallAttemptInput["correlation"];
  /**
   * Model Gateway hardening (ADR-0030 D4): supplying a context enables PII redaction,
   * prompt compression, and hash/cost span attributes for this call. Omit to keep the
   * legacy behaviour (unless `MODEL_GATEWAY_ENABLED=true`).
   */
  gateway?: ModelGatewayContext;
  /**
   * Audit recorder port (WP3). Bound by the product composition layer to the
   * telemetry recorder; absent = no audit row (platform default). Best-effort:
   * implementations must never throw into the call path.
   */
  recordAttempt?: AiCallRecorder;
  /** Trace-session factory seam; absent = zero-span no-op session. */
  startInferenceTrace?: StartInferenceTrace;
  /** Product context-prep interceptor seam; absent = no prep. */
  prepareSystemPrompt?: PrepareSystemPrompt;
}

export type { ModelGatewayContext };

/** Pulls the char counts the caller gave us into one bound, so one shape reaches the writer. */
export function resolveComponents(options?: CallProviderOptions, system?: string): AiCallPromptComponentsInput | null {
  const given = options?.promptComponents;
  if (!given) return system ? { systemChars: system.length, totalChars: system.length } : null;
  const known = Object.entries(given).filter(([, value]) => typeof value === "number" && Number.isFinite(value)) as [string, number][];
  if (!known.length) return system ? { systemChars: system.length, totalChars: system.length } : null;
  return Object.fromEntries(known) as AiCallPromptComponentsInput;
}

/**
 * Calls the model attached to a bot. Throws if the provider is not configured or the request fails.
 *
 * `model` carries the request shaping (key slot, custom headers, User-Agent). A bare provider
 * string is still accepted for callers that only know the provider; it then uses the provider's
 * primary key slot, no custom headers and the default User-Agent.
 *
 * Every attempt — success, HTTP error, timeout, malformed body, empty reply — is reported to
 * the bound `recordAttempt` port when one is supplied (product composition binds the telemetry
 * recorder). Recording is fire-and-forget and guarded: it cannot change the returned text or
 * replace the thrown error. The host, path, timeout and error messages are unchanged.
 */
export async function callProvider(
  target: ProviderModel | Provider,
  modelId: string,
  system: string,
  turns: ChatTurn[],
  sessionId?: string,
  options?: CallProviderOptions,
): Promise<string> {
  const tracing = (options?.startInferenceTrace ?? noopStartInferenceTrace)(options?.tracing, typeof target === "string" ? target : target.provider);
  try {
    return await callProviderImpl(target, modelId, system, turns, sessionId, options, tracing);
  } catch (error) {
    try { tracing.error(statusForError(error) as "error" | "timeout" | "malformed" | "empty"); } catch { /* preserve the original error */ }
    throw error;
  } finally { tracing.end(); }
}

async function callProviderImpl(
  target: ProviderModel | Provider, modelId: string, system: string, turns: ChatTurn[],
  sessionId: string | undefined, options: CallProviderOptions | undefined,
  tracing: InferenceTraceSession,
): Promise<string> {
  const model: ProviderModel = typeof target === "string" ? { provider: target, modelId } : { ...target, modelId: target.modelId || modelId };
  const provider = model.provider;
  const shaping = buildRequestShaping({
    model: {
      provider,
      keySlot: model.keySlot ?? null,
      keySlotIndex: model.keySlotIndex ?? null,
      headers: model.headers ?? [],
      userAgent: model.userAgent ?? "",
    },
    sessionId: sessionId?.trim() || randomUUID(),
    defaultUserAgent: options?.defaultUserAgent,
  });
  const key = shaping.key;
  if (!key) throw new Error("No API key configured");

  const normalised = normaliseTurns(turns);
  if (!normalised.length) throw new Error("Nothing to send");

  // D4 gateway transform (redaction/compression) BEFORE the payload is built, so neither
  // the provider wire body nor any recorded body ever carries matched PII. Off by default
  // unless the caller supplied gateway context or the global flag is on.
  const gatewayOn = modelGatewayActive(options?.gateway);
  // Local context-prep interceptor (fail-open): digest the data section first, so the
  // deterministic gateway transform below still redacts and bounds what actually ships.
  // startedAt sits above it so a prep round-trip is counted in the recorded latency.
  const startedAt = Date.now();
  const prep = options?.prepareSystemPrompt ? await options.prepareSystemPrompt(system) : null;
  const prepSystem = prep ? prep.system : system;
  const transformed: GatewayTransform | null = gatewayOn
    ? applyModelGateway({ system: prepSystem, turns: normalised, gateway: options?.gateway })
    : null;
  const messages = transformed ? transformed.turns : normalised;
  const effectiveSystem = transformed ? transformed.system : prepSystem;
  if (transformed) {
    tracing.setGatewayAttributes(gatewaySpanAttributes({
      gateway: options?.gateway, modelId: model.modelId, promptHash: transformed.promptHash,
      piiEntityCount: transformed.piiEntityCount, compressed: transformed.compressed,
      delegationRunId: options?.correlation?.delegationRunId ?? null,
    }));
  }

  const base = {
    provider,
    modelId: model.modelId,
    workflow: options?.workflow ?? "chat",
    actorId: options?.actorId ?? null,
    actorName: options?.actorName ?? "",
    promptComponents: resolveComponents(options, system),
    correlation: options?.correlation ?? null,
  };

  // The attempt is assembled here and recorded in exactly one place below, so a new provider
  // path cannot be added without either recording it or clearing the evidence on purpose.
  const attempt: Omit<AiCallAttemptInput, "status" | "latencyMs"> = { ...base };
  if (prep) {
    attempt.promptComponents = { ...attempt.promptComponents, prepChars: prep.prepChars };
    tracing.setGatewayAttributes({ "rimora.context_prep": `${prep.originalChars}->${prep.prepChars}` });
  }
  let status: ProviderCallStatus = "success";
  let text = "";

  try {
    // Resolved before the fetch so even a timeout row records exactly which endpoint was hit.
    const url = resolveProviderEndpoint(provider, model.modelId, model.baseUrl, model.apiType);
    attempt.endpoint = { ...splitEndpointUrl(url), method: "POST" };
    if (provider === "openai" || isOpenCodeProvider(provider)) {
      const openCode = isOpenCodeProvider(provider);
      // Custom headers and the User-Agent come from the model's request shaping; the
      // integration's own headers below always win on conflict.
      const headers: Record<string, string> = { ...shaping.headers, authorization: `Bearer ${key}` };
      if (openCode && !headers["x-opencode-session"]) {
        // OpenCode asks clients to send a stable per-conversation ID (required for Go and
        // recommended for Console prompt caching). A model that configures its own
        // x-opencode-session header (for example `ses_` + a fresh token) keeps it instead.
        headers["x-opencode-session"] = sessionId?.trim() || randomUUID();
      }
      const useResponses = model.apiType === "responses";
      const payload = useResponses
        ? { model: model.modelId, instructions: effectiveSystem, input: messages.map((message) => ({ role: message.role, content: message.content })) }
        : { model: model.modelId, messages: [{ role: "system", content: effectiveSystem }, ...messages] };
      attempt.requestHeaders = headers;
      attempt.requestBody = JSON.stringify(payload);
      const response = await postJson(url, headers, payload);
      attempt.responseHeaders = response.headers;
      attempt.responseBody = response.bodyText;
      attempt.responseJson = response.json;
      const data = asObj(response.json);
      if (useResponses) {
        text = responsesText(response.json);
      } else {
        const message = asObj(asObj(asArr(data.choices)[0]).message);
        text = typeof message.content === "string" ? message.content : "";
      }
    } else if (provider === "anthropic") {
      const headers = { ...shaping.headers, "x-api-key": key, "anthropic-version": "2023-06-01" };
      const payload = { model: model.modelId, max_tokens: 1024, system: effectiveSystem, messages };
      attempt.requestHeaders = headers;
      attempt.requestBody = JSON.stringify(payload);
      const response = await postJson(url, headers, payload);
      attempt.responseHeaders = response.headers;
      attempt.responseBody = response.bodyText;
      attempt.responseJson = response.json;
      const data = asObj(response.json);
      text = asArr(data.content)
        .map((part) => {
          const p = asObj(part);
          return p.type === "text" && typeof p.text === "string" ? p.text : "";
        })
        .join("");
    } else {
      const headers = { ...shaping.headers, "x-goog-api-key": key };
      const payload = {
        systemInstruction: { parts: [{ text: effectiveSystem }] },
        contents: messages.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
      };
      attempt.requestHeaders = headers;
      attempt.requestBody = JSON.stringify(payload);
      const response = await postJson(url, headers, payload);
      attempt.responseHeaders = response.headers;
      attempt.responseBody = response.bodyText;
      attempt.responseJson = response.json;
      const data = asObj(response.json);
      const content = asObj(asObj(asArr(data.candidates)[0]).content);
      text = asArr(content.parts)
        .map((part) => {
          const p = asObj(part);
          return typeof p.text === "string" ? p.text : "";
        })
        .join("");
    }

    text = text.trim();
    if (!text) {
      status = "empty";
      throw new Error("Provider returned an empty reply");
    }
    if (transformed) {
      // Hash what the provider returned; return the rehydrated text to the caller.
      tracing.setGatewayAttributes({ "rimora.response_hash": responseHashOf(text) });
      text = rehydrateText(text, transformed.vault);
    }
    return text;
  } catch (err) {
    if (status === "success") status = statusForError(err);
    if (err instanceof ProviderCallError) {
      attempt.error = err;
      attempt.httpStatus = err.httpStatus;
      attempt.errorCategory = err.category;
      attempt.responseHeaders = attempt.responseHeaders ?? err.responseHeaders;
      attempt.responseBody = attempt.responseBody ?? err.responseBody ?? undefined;
    } else {
      attempt.error = err;
      attempt.errorCategory = status === "empty" ? "empty_reply" : status === "timeout" ? "timeout" : undefined;
    }
    throw err;
  } finally {
    // Fire-and-forget by contract: `recordAiCall` never rejects, and it is not awaited so a
    // slow write cannot delay the reply. `void` documents that on purpose.
    tracing.usage(attempt.responseJson);
    try {
      void options?.recordAttempt?.({ ...attempt, status, latencyMs: Date.now() - startedAt }, tracing.auditObserver)?.catch(() => { /* best-effort audit */ });
    } catch { /* best-effort audit */ }
  }
}

/**
 * The status a failure maps to. A malformed body and a timeout are distinct from a 4xx/5xx so
 * the console can separate "the provider said no" from "the provider broke the syntax".
 */
export function statusForError(err: unknown): ProviderCallStatus {
  if (err instanceof ProviderCallError) {
    if (err.category === "malformed") return "malformed";
    if (err.category === "timeout") return "timeout";
    return "error";
  }
  const category = classifyProviderError(err, null);
  if (category === "timeout") return "timeout";
  if (category === "malformed") return "malformed";
  if (category === "empty_reply") return "empty";
  return "error";
}
