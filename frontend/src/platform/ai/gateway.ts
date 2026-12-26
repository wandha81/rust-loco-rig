import {
  applyModelGateway, gatewaySpanAttributes, modelGatewayActive, rehydrateText, responseHashOf,
  type GatewayTransform,
} from "./model-gateway";
import { randomUUID } from "node:crypto";
import { buildRequestShaping } from "./request-shaping";
import { isOpenCodeProvider, resolveProviderEndpoint, splitEndpointUrl } from "./provider-endpoints";
import {
  noopStartInferenceTrace,
  type AiCallAttemptInput, type InferenceTraceSession, type ProviderCallStatus,
} from "./contracts";
import type { ModelApiType, Provider } from "@/shared/model";
import {
  advertisedTool,
  formatToolDefinitions,
  formatToolExchange,
  normalizeToolCalls,
  providerFamily,
  successfulCalls,
  type AdvertisedTool,
  type NormalizedAssistantTurn,
  type NormalizedToolCall,
  type ToolResultForProvider,
} from "./tool-wire";
import { ProviderCallError, postJson, postProviderMedia } from "@/platform/ai/provider-transport";
import { asObj, normaliseTurns, resolveComponents, statusForError, type CallProviderOptions, type ChatTurn, type ProviderModel } from "./provider-text";

export { getConnections, normaliseTurns, callProvider } from "./provider-text";
export type { ChatTurn, ProviderModel, CallProviderOptions, ModelGatewayContext } from "./provider-text";

// Keep the historical gateway export while transport ownership lives in the model layer.
export { ProviderCallError, postProviderMedia };

/* ------------------------------------------------------------------------------------------------
 * Tool-aware provider calls (M2)
 *
 * `callProvider` above keeps its text-only contract: it is what every existing caller uses and
 * its behaviour is unchanged. A chat turn that is allowed to use tools calls `callProviderTurn`
 * instead, which returns the normalised assistant turn (text plus native tool calls) and the
 * transcript entries the next request must carry.
 * ---------------------------------------------------------------------------------------------- */

/** One extra message the model must see on the next request (OpenAI/Anthropic shape). */
export interface ProviderTranscriptMessage {
  role: "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: unknown;
  tool_call_id?: string;
}

/** One extra Google `contents` entry. */
export interface ProviderTranscriptContent {
  role: string;
  parts: unknown[];
}

/** A tool definition the server has already decided to advertise. */
export type ToolAdvert = AdvertisedTool;

export interface CallProviderTurnInput {
  target: ProviderModel | Provider;
  modelId: string;
  system: string;
  turns: ChatTurn[];
  sessionId?: string;
  options?: CallProviderOptions;
  /** Optional caller-owned cancellation signal; the provider transport still caps at `AI_PROVIDER_TIMEOUT_MS` (default 30 s). */
  signal?: AbortSignal;
  /** Empty or absent means: advertise no tools, behave exactly like the text-only path. */
  tools?: ToolAdvert[];
  /** Only the server-built DeepAgents coordinator may opt into its local `task` function. */
  allowDeepAgentsTask?: boolean;
  /** Transcript entries from earlier rounds of the same turn (already provider-shaped). */
  extraMessages?: ProviderTranscriptMessage[];
  extraContents?: ProviderTranscriptContent[];
}

export interface CallProviderTurnResult {
  /** True when the request advertised tools at all. */
  toolAware: boolean;
  /** Assistant text, trimmed. Empty on a tool-only turn. */
  text: string;
  /** Normalised calls, including malformed ones (which are refused, never executed). */
  turn: NormalizedAssistantTurn;
  calls: ReturnType<typeof successfulCalls>;
}

/**
 * Build the provider payload for one request. Exported so a fixture test can assert its shape.
 *
 * `extra.messages` / `extra.contents` carry the earlier rounds of a tool turn. Anthropic
 * associates a result with its call by the `tool_use` id inside those entries, and Google by the
 * `functionCall` name; both are written by `formatToolExchange`, so the association is made where
 * the shapes are defined rather than here.
 */
export function buildToolPayload(
  provider: string,
  modelId: string,
  system: string,
  messages: ChatTurn[],
  tools: ToolAdvert[],
  extra: { messages?: ProviderTranscriptMessage[]; contents?: ProviderTranscriptContent[] } = {},
  allowDeepAgentsTask = false,
  apiType: ModelApiType = "chat_completions",
): Record<string, unknown> {
  const family = providerFamily(provider);
  const definitions = formatToolDefinitions(provider, tools, allowDeepAgentsTask);
  if (family === "openai" && apiType === "responses") {
    const chatMessages = [
      { role: "system", content: system },
      ...messages.map((message) => ({ role: message.role, content: message.content })),
      ...(extra.messages ?? []),
    ];
    const input: Record<string, unknown>[] = [];
    for (const raw of chatMessages) {
      const message = asObj(raw);
      if (message.role === "tool") {
        input.push({ type: "function_call_output", call_id: message.tool_call_id, output: message.content });
      } else if (message.role === "assistant" && Array.isArray(message.tool_calls)) {
        if (typeof message.content === "string" && message.content) input.push({ role: "assistant", content: message.content });
        for (const rawCall of message.tool_calls) {
          const call = asObj(rawCall);
          const fn = asObj(call.function);
          input.push({ type: "function_call", call_id: call.id, name: fn.name, arguments: fn.arguments });
        }
      } else {
        input.push({ role: message.role, content: message.content });
      }
    }
    const toolsForResponses = definitions.map((definition) => {
      const fn = asObj(asObj(definition).function);
      return { type: "function", name: fn.name, description: fn.description, parameters: fn.parameters, strict: false };
    });
    return {
      model: modelId,
      instructions: system,
      input: input.filter((item) => item.role !== "system"),
      ...(toolsForResponses.length ? { tools: toolsForResponses, tool_choice: "auto" } : {}),
    };
  }
  if (family === "anthropic") {
    return {
      model: modelId,
      // A tool-aware turn needs room for the call plus the final answer; the text-only path
      // keeps its original 1,024-token ceiling.
      max_tokens: 2048,
      system,
      messages: [
        ...messages.map((message) => ({ role: message.role, content: message.content })),
        ...(extra.messages ?? []),
      ],
      ...(definitions.length ? { tools: definitions } : {}),
    };
  }
  if (family === "google") {
    return {
      systemInstruction: { parts: [{ text: system }] },
      contents: [
        ...messages.map((message) => ({
          role: message.role === "assistant" ? "model" : "user",
          parts: [{ text: message.content }],
        })),
        ...(extra.contents ?? []),
      ],
      ...(definitions.length ? { tools: [{ functionDeclarations: definitions }] } : {}),
    };
  }
  return {
    model: modelId,
    messages: [
      { role: "system", content: system },
      ...messages.map((message) => ({ role: message.role, content: message.content })),
      ...(extra.messages ?? []),
    ],
    ...(definitions.length ? { tools: definitions, tool_choice: "auto" } : {}),
  };
}

/**
 * One tool-aware provider request. Telemetry is recorded exactly as `callProvider` records it,
 * with the same workflow/actor fields, so `/ai-calls` shows tool turns in the normal list.
 */
export async function callProviderTurn(input: CallProviderTurnInput): Promise<CallProviderTurnResult> {
  const tracing = (input.options?.startInferenceTrace ?? noopStartInferenceTrace)(input.options?.tracing, typeof input.target === "string" ? input.target : input.target.provider);
  try {
    return await callProviderTurnImpl(input, tracing);
  } catch (error) {
    try {
      // A caller-owned abort is distinct from the transport's own 30-second deadline.
      // Audit classification and the original thrown value remain unchanged.
      const callerCancelled = input.signal?.aborted === true
        && ((error instanceof Error && error.name === "AbortError")
          || (input.signal.reason === error && !(error instanceof Error && error.name === "TimeoutError")));
      tracing.error(callerCancelled ? "cancelled" : statusForError(error) as "error" | "timeout" | "malformed" | "empty");
    } catch { /* preserve the original error */ }
    throw error;
  } finally { tracing.end(); }
}

async function callProviderTurnImpl(input: CallProviderTurnInput, tracing: InferenceTraceSession): Promise<CallProviderTurnResult> {
  const model: ProviderModel = typeof input.target === "string"
    ? { provider: input.target, modelId: input.modelId }
    : { ...input.target, modelId: input.target.modelId || input.modelId };
  const provider = model.provider;
  const allowDeepAgentsTask = input.allowDeepAgentsTask === true;
  const tools = (input.tools ?? [])
    .map((tool) => advertisedTool(tool, allowDeepAgentsTask))
    .filter((tool): tool is ToolAdvert => tool !== null);
  const shaped = buildRequestShaping({
    model: {
      provider,
      keySlot: model.keySlot ?? null,
      keySlotIndex: model.keySlotIndex ?? null,
      headers: model.headers ?? [],
      userAgent: model.userAgent ?? "",
    },
    sessionId: input.sessionId?.trim() || randomUUID(),
    defaultUserAgent: input.options?.defaultUserAgent,
  });
  const key = shaped.key;
  if (!key) throw new Error("No API key configured");

  // The same deterministic history bound as the text-only path, exported as `normaliseTurns`.
  const normalised = normaliseTurns(input.turns);
  if (!normalised.length) throw new Error("Nothing to send");

  // D4 gateway transform (shared with callProvider): redacts system + user/assistant
  // turns before the payload is built. Tool-result transcript entries are harness-built
  // bounded values and are not transformed here (documented scope of the hardening).
  const gatewayOn = modelGatewayActive(input.options?.gateway);
  const startedAt = Date.now();
  const base = {
    provider,
    modelId: model.modelId,
    workflow: input.options?.workflow ?? "chat",
    actorId: input.options?.actorId ?? null,
    actorName: input.options?.actorName ?? "",
    promptComponents: resolveComponents(input.options, input.system),
    correlation: input.options?.correlation ?? null,
  };
  const attempt: Omit<AiCallAttemptInput, "status" | "latencyMs"> = { ...base };
  let status: ProviderCallStatus = "success";

  try {
    // A caller abort that lands before the fetch must still reject here (and be recorded):
    // prep's await yields to a synchronous abort() in a way the transport cannot see yet.
    if (input.signal?.aborted) throw input.signal.reason;
    // Local context-prep interceptor (fail-open): digest the data section first, so the
    // deterministic gateway transform below still redacts and bounds what actually ships.
    // It runs inside the try so a prep round-trip counts in latency and an abort during it
    // still records an audit row, exactly like an abort during the main fetch.
    const prep = input.options?.prepareSystemPrompt ? await input.options.prepareSystemPrompt(input.system, input.signal) : null;
    if (input.signal?.aborted) throw input.signal.reason;
    if (prep) {
      attempt.promptComponents = { ...attempt.promptComponents, prepChars: prep.prepChars };
      tracing.setGatewayAttributes({ "rimora.context_prep": `${prep.originalChars}->${prep.prepChars}` });
    }
    const prepSystem = prep ? prep.system : input.system;
    const transformed: GatewayTransform | null = gatewayOn
      ? applyModelGateway({ system: prepSystem, turns: normalised, gateway: input.options?.gateway })
      : null;
    const messages = transformed ? transformed.turns : normalised;
    const effectiveSystem = transformed ? transformed.system : prepSystem;
    if (transformed) {
      tracing.setGatewayAttributes(gatewaySpanAttributes({
        gateway: input.options?.gateway, modelId: model.modelId, promptHash: transformed.promptHash,
        piiEntityCount: transformed.piiEntityCount, compressed: transformed.compressed,
        delegationRunId: input.options?.correlation?.delegationRunId ?? null,
      }));
    }
    const headers: Record<string, string> = provider === "anthropic"
      ? { ...shaped.headers, "x-api-key": key, "anthropic-version": "2023-06-01" }
      : provider === "google"
        ? { ...shaped.headers, "x-goog-api-key": key }
        : { ...shaped.headers, authorization: `Bearer ${key}` };
    if (isOpenCodeProvider(provider) && !headers["x-opencode-session"]) {
      headers["x-opencode-session"] = input.sessionId?.trim() || randomUUID();
    }
    const payload = buildToolPayload(provider, model.modelId, effectiveSystem, messages, tools, {
      messages: input.extraMessages,
      contents: input.extraContents,
    }, allowDeepAgentsTask, model.apiType ?? "chat_completions");
    attempt.requestHeaders = headers;
    attempt.requestBody = JSON.stringify(payload);
    const url = resolveProviderEndpoint(provider, model.modelId, model.baseUrl, model.apiType);
    attempt.endpoint = { ...splitEndpointUrl(url), method: "POST" };
    const response = await postJson(url, headers, payload, input.signal);
    attempt.responseHeaders = response.headers;
    attempt.responseBody = response.bodyText;
    attempt.responseJson = response.json;

    const turn = normalizeToolCalls(provider, response.json, allowDeepAgentsTask, model.apiType ?? "chat_completions");
    // A provider that sent neither text nor a native call has said nothing we can use.
    if (!turn.text && !turn.calls.length) {
      status = "empty";
      throw new Error("Provider returned an empty reply");
    }
    if (transformed) {
      tracing.setGatewayAttributes({ "rimora.response_hash": responseHashOf(turn.text) });
      turn.text = rehydrateText(turn.text, transformed.vault);
    }
    return { toolAware: tools.length > 0, text: turn.text, turn, calls: successfulCalls(turn) };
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
    tracing.usage(attempt.responseJson);
    try {
      void input.options?.recordAttempt?.({ ...attempt, status, latencyMs: Date.now() - startedAt }, tracing.auditObserver)?.catch(() => { /* best-effort audit */ });
    } catch { /* best-effort audit */ }
  }
}

/**
 * The transcript entries that carry one round's assistant calls and their results back to the
 * provider. Delegates to `formatToolExchange`, so the wire shape is defined in exactly one module.
 */
export function toolExchangeEntries(
  provider: string,
  turn: { text: string; calls: NormalizedToolCall[] },
  results: ToolResultForProvider[],
): { messages: ProviderTranscriptMessage[]; contents: ProviderTranscriptContent[] } {
  const exchange = formatToolExchange(provider, { text: turn.text, calls: turn.calls, results });
  return {
    messages: (exchange.messages ?? []) as unknown as ProviderTranscriptMessage[],
    contents: (exchange.contents ?? []) as unknown as ProviderTranscriptContent[],
  };
}
