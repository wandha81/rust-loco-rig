/**
 * Observability-plane configuration reads (ADR-0030 D1–D8, adapted to this repo).
 *
 * Following the `trace-spans.ts` / `delegation.ts` pattern, this `platform/config`
 * module is the one place that reads these variables. Every gate defaults off and
 * requires the exact literal `"true"`; the ingest token fails closed below 32 chars.
 * Read per invocation on purpose: flags must stay observable per request.
 */

/**
 * The one tenant of a single-workspace deployment (README: one deployment = one
 * workspace). Deployment configuration, not telemetry product state: platform
 * gateway transforms stamp it without importing features.
 */
export const RIMORA_TENANT_ID = "rimora-workspace";

/** D1/D2: register the single in-BFF OTel provider at server start. Off => no SDK at all. */
export function rimoraOtelEnabled(): boolean {
  return process.env.RIMORA_OTEL_ENABLED === "true";
}

/** D4: Model Gateway hardening (PII redaction, hashing, cost attribution) at the callProvider boundary. */
export function modelGatewayEnabled(): boolean {
  return process.env.MODEL_GATEWAY_ENABLED === "true";
}

/** Unified PH01–PH05 delivery + PH06–PH08 ops StateGraphs drive the lifecycle gates (ADR-0030 W2). */
export function unifiedDelegationGraphEnabled(): boolean {
  return process.env.UNIFIED_DELEGATION_GRAPH_ENABLED === "true";
}

/**
 * Bearer token for the external OTLP/HTTP ingest route (`POST /api/otel/v1/traces`).
 * Unset or under 32 chars disables the route (503) rather than accepting telemetry
 * unauthenticated. In-process spans never use this route — they write via the exporter.
 */
/** HMAC key for ApprovalLedger signatures (W1). Null when unset/short => rows stay hash-chained but unsigned. */
export function approvalTokenSecret(): string | null {
  const secret = process.env.APPROVAL_TOKEN_SECRET ?? "";
  return secret.length >= 32 ? secret : null;
}

export function otelIngestToken(): string | null {
  const token = process.env.OTEL_INGEST_TOKEN ?? "";
  return token.length >= 32 ? token : null;
}
