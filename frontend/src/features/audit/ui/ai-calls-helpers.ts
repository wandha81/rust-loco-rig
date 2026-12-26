import type { Tone } from "@/components/ui";
import type { AiCallFilters, AiCallStatus, AiCallWorkflow } from "@/features/telemetry/ui/ai-call-vocab";

/**
 * Shared leaves for the AI Calls console: status/workflow tones, the
 * body-preview budget, date/number formatting, and the filter-URL
 * builder. Extracted verbatim (slice 4ai).
 */
/** Rows a body preview renders before the operator asks for the rest of what was stored. */
export const BODY_PREVIEW_CHARS = 8_000;

export const STATUS_TONE: Record<AiCallStatus, Tone> = {
  success: "mint",
  error: "clay",
  timeout: "sun",
  malformed: "plum",
  empty: "neutral",
};

export const WORKFLOW_TONE: Record<AiCallWorkflow, Tone> = {
  chat: "lake",
  scrum: "mint",
  meeting: "plum",
  sdlc_report: "sun",
  tools: "clay",
  employee_chat: "lake",
};

export const dayOf = (iso: string) => iso.slice(0, 10);
export const timeOf = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
export const num = (value: number | null | undefined) => (value === null || value === undefined ? "—" : value.toLocaleString("en-US"));

/** Rebuilds the URL for a filter change, always dropping `page` unless a page is named. */
export function hrefFor(filters: AiCallFilters, call: string | null, overrides: Partial<{ page: number; call: string | null }> = {}): string {
  const params = new URLSearchParams();
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.provider !== "all") params.set("provider", filters.provider);
  if (filters.modelId) params.set("model", filters.modelId);
  if (filters.workflow !== "all") params.set("workflow", filters.workflow);
  if (filters.actorId !== null) params.set("actor", String(filters.actorId));
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.archived !== "active") params.set("archived", filters.archived);
  if (filters.traceId) params.set("traceId", filters.traceId);
  if (filters.runId) params.set("runId", filters.runId);
  const page = overrides.page ?? 1;
  if (page > 1) params.set("page", String(page));
  const selected = overrides.call === undefined ? call : overrides.call;
  if (selected) params.set("call", selected);
  const text = params.toString();
  return text ? `/ai-calls?${text}` : "/ai-calls";
}
