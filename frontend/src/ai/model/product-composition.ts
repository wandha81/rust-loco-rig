/**
 * Product composition for the platform AI gateway (WP3 slice 3c).
 *
 * The platform provider layer (`@/platform/ai/gateway`, `provider-text`) speaks only
 * the port types declared in `@/platform/ai/contracts`. This module is the one place
 * that binds the RIMORA product implementations — the telemetry audit recorder, the
 * inference-trace factory, and the context-prep interceptor — into `CallProviderOptions`
 * so existing callers keep identical behavior (audited calls, spans, prep) without the
 * platform layer importing features.
 *
 * Server-only: the bound implementations reach the database and the OTel SDK.
 */
import { recordAiCall, startInferenceTrace } from "@/features/telemetry";
import type { AiCallRecorder, PrepareSystemPrompt, StartInferenceTrace } from "@/platform/ai/contracts";
import { prepareSystemPrompt } from "./context-prep";
import type { CallProviderOptions } from "@/platform/ai/gateway";

/** Telemetry audit recorder bound to the platform `AiCallRecorder` port (fire-and-forget by contract). */
export const recordProviderAttempt: AiCallRecorder = (attempt, onInserted) => recordAiCall(attempt, onInserted);

/** Telemetry inference-trace factory bound to the platform `StartInferenceTrace` seam. */
export const startProductInferenceTrace: StartInferenceTrace = (tracing, provider) =>
  startInferenceTrace(tracing, provider);

/** Product context-prep interceptor bound to the platform `PrepareSystemPrompt` seam. */
export const prepareProductSystemPrompt: PrepareSystemPrompt = (system, signal) =>
  prepareSystemPrompt(system, signal);

/**
 * Default provider-call options with every product seam bound. Spread these
 * underneath caller options so an explicit caller value still wins:
 * `callProvider(target, model, system, { ...productProviderOptions, ...options })`
 * — the same posture the orchestrator uses for its tool services.
 */
export const productProviderOptions: Pick<CallProviderOptions, "recordAttempt" | "startInferenceTrace" | "prepareSystemPrompt"> = {
  recordAttempt: recordProviderAttempt,
  startInferenceTrace: startProductInferenceTrace,
  prepareSystemPrompt: prepareProductSystemPrompt,
};
