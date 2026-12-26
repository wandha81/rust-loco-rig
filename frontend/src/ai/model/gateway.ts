/**
 * Product AI gateway facade (WP3 slice 3c).
 *
 * The provider workflow itself lives in `@/platform/ai/gateway` behind port types
 * (`AiCallRecorder`, `StartInferenceTrace`, `PrepareSystemPrompt`). This facade keeps
 * the historical import path and behavior for existing callers: every call binds the
 * telemetry audit recorder, trace factory, and context-prep interceptor from
 * `product-composition`, exactly as before.
 */
import {
  callProvider as platformCallProvider,
  callProviderTurn as platformCallProviderTurn,
  type CallProviderOptions,
  type CallProviderTurnInput,
  type ChatTurn,
  type ProviderModel,
} from "@/platform/ai/gateway";
import type { Provider } from "@/shared/model";
import { productProviderOptions } from "./product-composition";

export {
  ProviderCallError,
  buildToolPayload,
  getConnections,
  normaliseTurns,
  postProviderMedia,
  toolExchangeEntries,
} from "@/platform/ai/gateway";
export type {
  CallProviderOptions,
  CallProviderTurnInput,
  CallProviderTurnResult,
  ChatTurn,
  ModelGatewayContext,
  ProviderModel,
  ProviderTranscriptContent,
  ProviderTranscriptMessage,
  ToolAdvert,
} from "@/platform/ai/gateway";

/** Text provider call with product seams bound (telemetry recorder, trace factory, context-prep). */
export function callProvider(
  target: ProviderModel | Provider,
  modelId: string,
  system: string,
  turns: ChatTurn[],
  sessionId?: string,
  options?: CallProviderOptions,
): Promise<string> {
  return platformCallProvider(target, modelId, system, turns, sessionId, { ...productProviderOptions, ...options });
}

/** Tool-aware provider call with product seams bound (telemetry recorder, trace factory, context-prep). */
export function callProviderTurn(input: CallProviderTurnInput) {
  return platformCallProviderTurn({
    ...input,
    options: { ...productProviderOptions, ...input.options },
  });
}
