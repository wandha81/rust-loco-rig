import type { AiCallErrorCategory, AiCallPromptComponents, AiCallStatus, AiCallWorkflow } from "./ai-call-format";
import type { Provider } from "@/shared/model";

/**
 * One provider attempt exactly as the call site assembles it, before `recordAiCall` turns it
 * into an `ai_calls` telemetry row. It lives beside the format rules rather than in them so
 * the row-mapping module stays the pure DTO layer (ratchet: neither file may grow).
 */
export interface AiCallAttempt {
  provider: Provider;
  modelId: string;
  workflow: AiCallWorkflow;
  actorId: number | null;
  actorName: string;
  status: AiCallStatus;
  latencyMs: number;
  /** Typed failure, when the attempt failed; used only to pick a safe category. */
  error?: unknown;
  /** HTTP status, when the response was received. */
  httpStatus?: number | null;
  /** Serialised request body, before redaction, used for the hash and the byte size. */
  requestBody?: string | null;
  /** Headers as sent — redacted here, never stored raw. */
  requestHeaders?: Record<string, string> | null;
  responseHeaders?: Record<string, string> | null;
  /** Parsed provider body when there was one; `text` is the raw body as received. */
  responseJson?: unknown;
  responseBody?: string | null;
  promptComponents?: AiCallPromptComponents | null;
  /**
   * The exact provider endpoint this attempt hit (origin, path+query, method), captured at
   * call time so `/ai-calls` can show where a request actually went. Null when the attempt
   * failed before a URL was resolved (no key, no model) or for pre-existing rows.
   */
  endpoint?: {
    baseUrl: string;
    path: string;
    method: string;
  } | null;
  /** An explicit category, when the call site already knows better than the heuristic. */
  errorCategory?: AiCallErrorCategory | null;
  /**
   * Phase 3E: optional delegation/task/run correlation written to the additive nullable
   * columns. Observational only — no caller supplies it today, so existing rows stay
   * byte-identical, and it never touches the provider-reported usage fields.
   */
  correlation?: {
    delegationRunId?: string | null;
    agentTaskId?: string | null;
    runId?: string | null;
  } | null;
  /** Milliseconds to wait before the write is abandoned. Exposed for tests only. */
  writeBudgetMs?: number;
}
