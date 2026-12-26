/**
 * AI-call vocabulary (extracted from `ai-call-format.ts`): workflows,
 * statuses, error categories, labels, bounds, and type guards. Pure.
 */

export type ProviderName = "openai" | "anthropic" | "google" | "opencode" | "opencode_payg";

/* ---------- vocabulary ---------- */

export const AI_CALL_WORKFLOWS = ["chat", "scrum", "meeting", "sdlc_report", "tools", "employee_chat"] as const;

export type AiCallWorkflow = (typeof AI_CALL_WORKFLOWS)[number];

export const AI_CALL_WORKFLOW_LABEL: Record<AiCallWorkflow, string> = {
  chat: "Chat",
  scrum: "Stand-up",
  meeting: "Meeting",
  sdlc_report: "SDLC document",
  tools: "Tool run",
  employee_chat: "Employee chat",
};

export const AI_CALL_STATUSES = ["success", "error", "timeout", "malformed", "empty"] as const;

export type AiCallStatus = (typeof AI_CALL_STATUSES)[number];

export const AI_CALL_STATUS_LABEL: Record<AiCallStatus, string> = {
  success: "Success",
  error: "Error",
  timeout: "Timeout",
  malformed: "Malformed reply",
  empty: "Empty reply",
};

/** Safe failure classes. Raw provider text is logged server-side and never stored. */

export const AI_CALL_ERROR_CATEGORIES = [
  "http_4xx",
  "http_5xx",
  "timeout",
  "network",
  "malformed",
  "empty_reply",
  "no_key",
] as const;

export type AiCallErrorCategory = (typeof AI_CALL_ERROR_CATEGORIES)[number];

export const AI_CALL_ERROR_CATEGORY_LABEL: Record<AiCallErrorCategory, string> = {
  http_4xx: "Provider rejected the request",
  http_5xx: "Provider error",
  timeout: "Timed out",
  network: "Network failure",
  malformed: "Unreadable response",
  empty_reply: "Empty reply",
  no_key: "No API key",
};

/**
 * Where the counts came from. `provider` is authoritative; `missing` means the provider
 * reported nothing usable. There is no `estimated` on purpose — an estimate never reaches a
 * token column, so a number in one is always a measurement.
 */

export const AI_CALL_USAGE_SOURCES = ["provider", "missing"] as const;

export type AiCallUsageSource = (typeof AI_CALL_USAGE_SOURCES)[number];

/** Archived-state filter, mirroring `AuditState`. */

export const AI_CALL_STATES = ["active", "archived", "all"] as const;

export type AiCallState = (typeof AI_CALL_STATES)[number];

export const AI_CALL_PAGE_SIZE = 25;

export const AI_CALL_PAGE_SIZE_MAX = 100;

/** Body-capture ceilings, enforced server-side. */

export const AI_CALL_MAX_BODY_CHARS = 1_000_000;

export const AI_CALL_DEFAULT_BODY_CHARS = 262_144;

export const AI_CALL_MAX_RETENTION_DAYS = 3_650;

export const AI_CALL_DEFAULT_RETENTION_DAYS = 365;
/** A telemetry insert that has not settled by now is abandoned so the reply is not delayed. */

export const AI_CALL_WRITE_BUDGET_MS = 2_000;
/** Stored header values are capped; a provider cannot bloat a row through a header. */

export const AI_CALL_HEADER_VALUE_MAX = 300;

/* ---------- DTOs ---------- */

/** Prompt-layer character counts. Estimates for diagnostics; never token counts. */

export function isAiCallWorkflow(value: unknown): value is AiCallWorkflow {
  return typeof value === "string" && (AI_CALL_WORKFLOWS as readonly string[]).includes(value);
}

export function isAiCallStatus(value: unknown): value is AiCallStatus {
  return typeof value === "string" && (AI_CALL_STATUSES as readonly string[]).includes(value);
}

export function isAiCallErrorCategory(value: unknown): value is AiCallErrorCategory {
  return typeof value === "string" && (AI_CALL_ERROR_CATEGORIES as readonly string[]).includes(value);
}

export function isAiCallUsageSource(value: unknown): value is AiCallUsageSource {
  return value === "provider" || value === "missing";
}

export function isAiCallState(value: unknown): value is AiCallState {
  return typeof value === "string" && (AI_CALL_STATES as readonly string[]).includes(value);
}
