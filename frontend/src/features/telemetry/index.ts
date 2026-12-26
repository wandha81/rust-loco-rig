/** Public surface of the telemetry context (ADR-0030 D1–D8): provider registration + span store reads/writes. */
export { registerRimoraOtel, dbPricingResolver } from "./infrastructure/provider";
export { GenAiSpanProcessor, TokenCostProcessor, TokenCostExporter, applySpanCost, type PricingResolver } from "./infrastructure/processors";
export { RIMORA_ATTR, sanitizeSpanAttributes, attributesCarryContent, sha256Hex, type SpanAttributeValue } from "./infrastructure/semconv";
export { withRimoraContext, getRimoraContext, RIMORA_TENANT_ID, type RimoraContext } from "./infrastructure/context";
export { resolveInferenceTracing, startInferenceTrace, type InferenceTracing } from "./infrastructure/ai-trace";
export {
  SqliteSpanExporter, persistSpanRows, persistOtlpBatch, readableSpanToRow,
  listStoredSpansSince, listSpansByTrace, costSummarySince, proposePolicyChanges,
  type CostSummaryRow, type PolicyProposal, type StoredSpan, type SpanRowInput,
} from "./infrastructure/span-store";
export {
  loadOtelSpansForRun, summarizeOtelCost, type OtelCostByPhaseRow,
} from "./infrastructure/cockpit-spans";
export {
  recordAiCall, recordNoKeyAiCall, getAiCalls, getAiCallDetail, getAiCallAggregates,
  getAiCallSettings, saveAiCallSettings, getAiCallTraceSpans, resolveAiCallTraceRunId,
  archiveAiCallsBefore, countAiCallsOutsideWindow, reconcileAiCallBodies,
  AI_CALL_ARCHIVE_CHUNK, AI_CALL_P95_SAMPLE, AI_CALL_DEFAULT_WORKFLOW,
  type AiCallBodyReconciliationReport,
} from "./infrastructure/ai-calls";
export type { AiCallAttempt } from "./domain/ai-call-attempt";
export { AI_CALL_SETTINGS_DEFAULT, AI_CALL_STATUS_LABEL, AI_CALL_WORKFLOW_LABEL, aiCallArchiveCutoff, isAiCallStatus, isAiCallWorkflow, validateAiCallSettings } from "./domain/ai-call-format";
export { safeErrorCategory, type AiCallErrorCategory, type AiCallPromptComponents, type AiCallStatus, type AiCallWorkflow } from "./domain/ai-call-format";
export type { AiCallSpanDTO } from "./domain/ai-call-spans";
export type { StoredSpanLike } from "./domain/span-adapter";
