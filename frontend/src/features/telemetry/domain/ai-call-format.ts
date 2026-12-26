/**
 * AI-call telemetry — pure helpers, DTOs and validation.
 *
 * These modules are deliberately dependency-free (no database, no `server-only`, no runtime
 * imports beyond relative siblings) so `node --test` can exercise the redaction, usage-normalisation and validation
 * rules directly. `src/lib/ai-calls.ts` holds the database side and imports from here.
 *
 * The rules implemented here are the security boundary for telemetry:
 *   • a credential header value is never returned, on either side of the wire;
 *   • a token count is either provider-reported or absent — never estimated;
 *   • a body is captured only when the operator opts in, and then only up to a hard cap.
 */

/** Mirror of `Provider` in `./types`. Type-only, so this module stays import-free at runtime. */
import { AI_CALL_DEFAULT_BODY_CHARS, AI_CALL_DEFAULT_RETENTION_DAYS, AI_CALL_MAX_BODY_CHARS, AI_CALL_MAX_RETENTION_DAYS, AI_CALL_PAGE_SIZE, AI_CALL_PAGE_SIZE_MAX, AI_CALL_WRITE_BUDGET_MS, isAiCallState, isAiCallStatus, isAiCallWorkflow } from "./ai-call-vocab";
import type { ProviderName } from "./ai-call-vocab";
import { AI_CALL_SETTINGS_DEFAULT } from "./ai-call-dto";
import type { AiCallFilters, AiCallObservabilitySettingsDTO } from "./ai-call-dto";
import { asInt } from "./ai-call-redaction";
import { PROVIDER_NAMES, isObject } from "./ai-call-usage";
export * from "./ai-call-vocab";
export * from "./ai-call-dto";
export * from "./ai-call-usage";
export * from "./ai-call-redaction";

export function validateAiCallSettings(input: unknown): string | null {
  if (!isObject(input)) return "The observability settings are missing.";
  if (typeof input.captureBodies !== "boolean") return "Choose whether call bodies may be stored.";
  const maxBodyChars = input.maxBodyChars;
  if (typeof maxBodyChars !== "number" || !Number.isInteger(maxBodyChars) || maxBodyChars < 0 || maxBodyChars > AI_CALL_MAX_BODY_CHARS) {
    return `Keep each stored body to between 0 and ${AI_CALL_MAX_BODY_CHARS.toLocaleString("en-US")} characters.`;
  }
  const retentionDays = input.retentionDays;
  if (typeof retentionDays !== "number" || !Number.isInteger(retentionDays) || retentionDays < 0 || retentionDays > AI_CALL_MAX_RETENTION_DAYS) {
    return `Keep call records for between 0 and ${AI_CALL_MAX_RETENTION_DAYS.toLocaleString("en-US")} days.`;
  }
  return null;
}

/** Reads the stored JSON row, falling back to the safe defaults for anything malformed. */
export function parseAiCallSettings(raw: string | null | undefined): AiCallObservabilitySettingsDTO {
  if (!raw) return { ...AI_CALL_SETTINGS_DEFAULT };
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      // Anything but an explicit `true` leaves capture off — a corrupt row must never start
      // persisting prompt content.
      captureBodies: parsed.captureBodies === true,
      maxBodyChars:
        typeof parsed.maxBodyChars === "number" &&
        Number.isInteger(parsed.maxBodyChars) &&
        parsed.maxBodyChars >= 0 &&
        parsed.maxBodyChars <= AI_CALL_MAX_BODY_CHARS
          ? parsed.maxBodyChars
          : AI_CALL_DEFAULT_BODY_CHARS,
      retentionDays:
        typeof parsed.retentionDays === "number" &&
        Number.isInteger(parsed.retentionDays) &&
        parsed.retentionDays >= 0 &&
        parsed.retentionDays <= AI_CALL_MAX_RETENTION_DAYS
          ? parsed.retentionDays
          : AI_CALL_DEFAULT_RETENTION_DAYS,
    };
  } catch {
    return { ...AI_CALL_SETTINGS_DEFAULT };
  }
}

/* ---------- filters ---------- */

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export function parseAiCallFilters(params: Record<string, string | string[] | undefined>): AiCallFilters {
  const provider = first(params.provider);
  const workflow = first(params.workflow);
  const status = first(params.status);
  const archived = first(params.archived);
  const from = first(params.from);
  const to = first(params.to);
  const page = asInt(first(params.page)) ?? 1;
  const pageSize = Math.min(AI_CALL_PAGE_SIZE_MAX, asInt(first(params.pageSize)) ?? AI_CALL_PAGE_SIZE);
  return {
    from: DAY_RE.test(from) ? from : "",
    to: DAY_RE.test(to) ? to : "",
    provider: (PROVIDER_NAMES as readonly string[]).includes(provider) ? (provider as ProviderName) : "all",
    modelId: first(params.model).trim().slice(0, 120),
    workflow: isAiCallWorkflow(workflow) ? workflow : "all",
    actorId: asInt(first(params.actor)),
    status: isAiCallStatus(status) ? status : "all",
    archived: isAiCallState(archived) ? archived : "active",
    traceId: first(params.traceId).trim().slice(0, 200),
    runId: first(params.runId).trim().slice(0, 200),
    page,
    pageSize,
  };
}

/* ---------- row mapping ---------- */

/** The columns a summary needs. Structural, so this module never imports the schema. */
export function aiCallArchiveCutoff(days: number, now = new Date()): Date | null {
  if (!Number.isFinite(days) || days <= 0) return null;
  return new Date(now.getTime() - days * 86_400_000);
}

/* ---------- write isolation ---------- */

/**
 * Runs a telemetry write so that it can never fail the operation it observes (ADR-04).
 *
 * The write is abandoned after `timeoutMs` and every failure is swallowed to a boolean — the
 * caller keeps the provider's answer and its own control flow. Only the error *name* is
 * logged: a message could quote a response body.
 */
export async function guardWrite(
  write: (signal: AbortSignal) => Promise<unknown>,
  options: { timeoutMs?: number; label?: string; onProblem?: (message: string) => void } = {},
): Promise<boolean> {
  const timeoutMs = options.timeoutMs ?? AI_CALL_WRITE_BUDGET_MS;
  const label = options.label ?? "ai-calls";
  const onProblem = options.onProblem ?? ((message: string) => console.error(message));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();
  try {
    const settled = write(controller.signal).then(
      () => "done" as const,
      (err: unknown) => {
        onProblem(`[${label}] telemetry write failed (${err instanceof Error ? err.name : typeof err})`);
        return "failed" as const;
      },
    );
    const expired = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => {
        controller.abort(new Error("telemetry write timeout"));
        resolve("timeout");
      }, timeoutMs);
    });
    const outcome = await Promise.race([settled, expired]);
    if (outcome === "timeout") {
      onProblem(`[${label}] telemetry write abandoned after ${timeoutMs} ms`);
      return false;
    }
    return outcome === "done";
  } catch (err) {
    onProblem(`[${label}] telemetry write failed (${err instanceof Error ? err.name : typeof err})`);
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
