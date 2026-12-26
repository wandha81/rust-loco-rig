/**
 * AI-call DTOs (extracted from `ai-call-format.ts`): summary/detail/
 * aggregate/filter shapes, settings default, and row->DTO mapping. Pure.
 */

import { AI_CALL_DEFAULT_BODY_CHARS, AI_CALL_DEFAULT_RETENTION_DAYS, isAiCallErrorCategory, isAiCallStatus, isAiCallUsageSource, isAiCallWorkflow } from "./ai-call-vocab";
import type { AiCallErrorCategory, AiCallState, AiCallStatus, AiCallUsageSource, AiCallWorkflow, ProviderName } from "./ai-call-vocab";
import { asProvider } from "./ai-call-usage";

export interface AiCallPromptComponents {
  systemChars?: number;
  contextChars?: number;
  skillsChars?: number;
  historyChars?: number;
  userTurnChars?: number;
  totalChars?: number; prepChars?: number; // prepChars: post-prep system size, when the local interceptor ran
}

/** What the console lists: enough to triage, never a body or a header. */

export interface AiCallSummaryDTO {
  id: number;
  callId: string;
  /** ISO-8601 UTC. */
  createdAt: string;
  provider: ProviderName;
  modelId: string;
  workflow: AiCallWorkflow;
  actorId: number | null;
  actorName: string;
  status: AiCallStatus;
  latencyMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  usageSource: AiCallUsageSource; endpointBaseUrl: string | null; endpointPath: string | null; endpointMethod: string | null; // exact endpoint, null on pre-endpoint rows
  requestBytes: number;
  responseBytes: number;
  archived: boolean;
}

/** One call in full: redacted headers, opt-in bodies, prompt sizes and the raw usage object. */

export interface AiCallDetailDTO extends AiCallSummaryDTO {
  errorCategory: AiCallErrorCategory | null;
  providerRequestId: string | null;
  cacheReadTokens: number | null;
  cacheCreationTokens: number | null;
  requestHash: string;
  responseHash: string;
  requestHeaders: Record<string, string> | null;
  responseHeaders: Record<string, string> | null;
  requestBody: string | null;
  responseBody: string | null;
  bodyCaptured: boolean;
  bodyTruncated: boolean;
  promptComponents: AiCallPromptComponents | null;
  usageRaw: Record<string, unknown> | null;
  archivedAt: string | null;
}

/** One `GROUP BY provider, model, workflow` row for the token/latency visualiser. */

export interface AiCallAggregateDTO {
  provider: ProviderName;
  modelId: string;
  workflow: AiCallWorkflow;
  calls: number;
  errors: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  /** Calls in this group that reported usage; the token sums cover only these. */
  reported: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
}

export interface AiCallFilters {
  /** Inclusive YYYY-MM-DD day bounds; empty means unbounded. */
  from: string;
  to: string;
  provider: ProviderName | "all";
  /** Free-text model match; empty means any. */
  modelId: string;
  workflow: AiCallWorkflow | "all";
  actorId: number | null;
  status: AiCallStatus | "all";
  archived: AiCallState;
  /** Console trace/run filters; free text like `modelId`, empty means any. */
  traceId: string;
  runId: string;
  page: number;
  pageSize: number;
}

export interface AiCallPageDTO {
  rows: AiCallSummaryDTO[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
}

/** Stored in `assistant_settings.ai_call_observability`. */

export interface AiCallObservabilitySettingsDTO {
  /** Off by default: a body carries prompts, rank-scoped context and organization records. */
  captureBodies: boolean;
  maxBodyChars: number;
  retentionDays: number;
}

export const AI_CALL_SETTINGS_DEFAULT: AiCallObservabilitySettingsDTO = {
  captureBodies: false,
  maxBodyChars: AI_CALL_DEFAULT_BODY_CHARS,
  retentionDays: AI_CALL_DEFAULT_RETENTION_DAYS,
};

/* ---------- narrowing ---------- */

export interface AiCallSummaryRow {
  id: number;
  callId: string;
  createdAt: Date;
  provider: string;
  modelId: string;
  workflow: string;
  actorId: number | null;
  actorName: string;
  status: string;
  latencyMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  usageSource: string; endpointBaseUrl: string | null; endpointPath: string | null; endpointMethod: string | null;
  requestBytes: number;
  responseBytes: number;
  archivedAt: Date | null;
}

export interface AiCallDetailRow extends AiCallSummaryRow {
  errorCategory: string | null;
  providerRequestId: string | null;
  cacheReadTokens: number | null;
  cacheCreationTokens: number | null;
  requestHash: string;
  responseHash?: string;
  requestHeadersJson: Record<string, string> | null;
  responseHeadersJson: Record<string, string> | null;
  requestBody: string | null;
  responseBody: string | null;
  bodyStorage: string;
  bodyCaptured: boolean;
  bodyTruncated: boolean;
  promptComponentsJson: AiCallPromptComponents | null;
  usageRawJson: Record<string, unknown> | null;
}

/**
 * The list projection. Bodies and headers are dropped here, not in the component, so a page
 * that forgets to filter still cannot ship prompt content to the browser.
 */

export function toSummaryDTO(row: AiCallSummaryRow): AiCallSummaryDTO {
  return {
    id: row.id, callId: row.callId, createdAt: row.createdAt.toISOString(), provider: asProvider(row.provider),
    modelId: row.modelId, workflow: isAiCallWorkflow(row.workflow) ? row.workflow : "chat",
    actorId: row.actorId, actorName: row.actorName, status: isAiCallStatus(row.status) ? row.status : "error",
    latencyMs: row.latencyMs, inputTokens: row.inputTokens, outputTokens: row.outputTokens, totalTokens: row.totalTokens,
    usageSource: isAiCallUsageSource(row.usageSource) ? row.usageSource : "missing",
    endpointBaseUrl: row.endpointBaseUrl, endpointPath: row.endpointPath, endpointMethod: row.endpointMethod, requestBytes: row.requestBytes, responseBytes: row.responseBytes, archived: row.archivedAt !== null,
  };
}

/** The detail projection: everything above plus the optional, already-redacted extras. */

export function toDetailDTO(row: AiCallDetailRow): AiCallDetailDTO {
  return {
    ...toSummaryDTO(row),
    errorCategory: isAiCallErrorCategory(row.errorCategory) ? row.errorCategory : null,
    providerRequestId: row.providerRequestId,
    cacheReadTokens: row.cacheReadTokens,
    cacheCreationTokens: row.cacheCreationTokens,
    requestHash: row.requestHash,
    responseHash: row.responseHash ?? "",
    requestHeaders: row.requestHeadersJson ?? null,
    responseHeaders: row.responseHeadersJson ?? null,
    requestBody: row.requestBody ?? null,
    responseBody: row.responseBody ?? null,
    bodyCaptured: row.bodyCaptured,
    bodyTruncated: row.bodyTruncated,
    promptComponents: row.promptComponentsJson ?? null,
    usageRaw: row.usageRawJson ?? null,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
  };
}

/* ---------- retention ---------- */

/** Null when the window keeps everything. Mirrors `retentionCutoff` for the audit trail. */
