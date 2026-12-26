import type { Context, Tracer } from "@opentelemetry/api";
import type { Provider } from "@/shared/model";

/**
 * Generic provider-transport contract (WP3 platform seam).
 *
 * This module is the ONLY vocabulary the generic transport layer
 * (`platform/ai`) shares with product code. It deliberately knows nothing
 * about RIMORA telemetry storage: audit recording is a product concern
 * behind the `AiCallRecorder` port below, bound by composition roots to
 * the telemetry feature's implementation. Platform code must never import
 * features, `src/lib`, or product DTOs (architecture rule
 * `platform-not-up`); the one shared dependency is the pure provider
 * vocabulary in `@/shared/model`.
 */

/**
 * Wire-level failure categories for a provider attempt.
 *
 * Values intentionally mirror the telemetry feature's `AiCallErrorCategory`
 * (`features/telemetry/domain/ai-call-format`): the recorder maps them
 * identity-wise into audit rows. A contract test pins the two unions and
 * both classifiers to the same behavior so they cannot drift silently.
 */
export const PROVIDER_ERROR_CATEGORIES = [
  "http_4xx",
  "http_5xx",
  "timeout",
  "network",
  "malformed",
  "empty_reply",
  "no_key",
] as const;
export type ProviderErrorCategory = (typeof PROVIDER_ERROR_CATEGORIES)[number];

/**
 * One provider attempt as the transport layer reports it to the audit port.
 * Workflow/status use the closed `ProviderWorkflow`/`ProviderCallStatus`
 * vocabularies declared below, mirroring the telemetry feature's unions so
 * the recorder port stays assignable at the composition boundary. Mirrors the telemetry attempt
 * shape field-for-field where the transport produces data.
 */
export interface AiCallAttemptInput {
  provider: Provider;
  modelId: string;
  workflow: ProviderWorkflow;
  actorId: number | null;
  actorName: string;
  status: ProviderCallStatus;
  latencyMs: number;
  error?: unknown;
  httpStatus?: number | null;
  requestBody?: string | null;
  requestHeaders?: Record<string, string> | null;
  responseHeaders?: Record<string, string> | null;
  responseJson?: unknown;
  responseBody?: string | null;
  promptComponents?: AiCallPromptComponentsInput | null;
  endpoint?: { baseUrl: string; path: string; method: string } | null;
  errorCategory?: ProviderErrorCategory | null;
  correlation?: {
    delegationRunId?: string | null;
    agentTaskId?: string | null;
    runId?: string | null;
  } | null;
  writeBudgetMs?: number;
}

/** Prompt-structure sizes carried on an attempt (never content). Mirrors the telemetry shape. */
export interface AiCallPromptComponentsInput {
  systemChars?: number;
  contextChars?: number;
  skillsChars?: number;
  historyChars?: number;
  userTurnChars?: number;
  totalChars?: number;
  /** Post-prep system size, when the local interceptor ran. */
  prepChars?: number;
}

/**
 * Audit-recording port. Product telemetry implements it over the `ai_calls`
 * store; transport/workflow code depends only on this signature. Recording
 * is best-effort by contract: implementations must never throw into the
 * provider call path. `onInserted` is the tracing session's correlation
 * observer (span ↔ audit row), mirroring the telemetry recorder's shape.
 */
export type AiCallRecorder = (attempt: AiCallAttemptInput, onInserted?: (callId: string) => void) => Promise<void>;

/** Workflow vocabulary. Mirrors the telemetry feature's `AI_CALL_WORKFLOWS`. */
export const PROVIDER_WORKFLOWS = ["chat", "scrum", "meeting", "sdlc_report", "tools", "employee_chat"] as const;
export type ProviderWorkflow = (typeof PROVIDER_WORKFLOWS)[number];

/** Attempt outcome vocabulary. Mirrors the telemetry feature's `AI_CALL_STATUSES`. */
export const PROVIDER_CALL_STATUSES = ["success", "error", "timeout", "malformed", "empty"] as const;
export type ProviderCallStatus = (typeof PROVIDER_CALL_STATUSES)[number];

/** Explicit tracing seam a caller may supply (shape mirrors the telemetry seam). */
export interface ProviderCallTracing {
  tracer: Tracer;
  parent?: Context;
  /** Nonpersistent, best-effort notification after an audit row insert; never an authorization input. */
  onAuditCorrelation?: (value: { traceId: string; spanId: string; callId: string }) => void | Promise<void>;
}

/** Per-call tracing session produced by a `StartInferenceTrace` factory. All methods best-effort. */
export interface InferenceTraceSession {
  auditObserver?: (callId: string) => void;
  usage(body: unknown): void;
  setGatewayAttributes(attrs: Record<string, string | number | boolean>): void;
  error(category: string): void;
  end(): void;
}

/** Factory seam: telemetry implements span creation; platform defaults to a no-op session. */
export type StartInferenceTrace = (tracing: ProviderCallTracing | undefined, provider: string) => InferenceTraceSession;

/** No-op trace session: the zero-span legacy behavior when no factory is bound. */
export const noopStartInferenceTrace: StartInferenceTrace = () => ({
  usage() { /* no span */ },
  setGatewayAttributes() { /* no span */ },
  error() { /* no span */ },
  end() { /* no span */ },
});

/** Result of the product context-prep interceptor (digest of the prompt data section). */
export interface PreparedSystemPrompt {
  system: string;
  /** Post-prep system size, recorded as promptComponents.prepChars. */
  prepChars: number;
  /** Pre-prep size, for the span attribute. */
  originalChars: number;
}

/**
 * Context-prep seam. The prep interceptor owns RIMORA prompt structure
 * (anchors, digest instructions) and lives in the product layer; the
 * platform workflow invokes it only when bound. Fail-open: null = send original.
 */
export type PrepareSystemPrompt = (system: string, signal?: AbortSignal) => Promise<PreparedSystemPrompt | null>;

/** Model Gateway hardening context supplied per call (ADR-0030 D4). */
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
