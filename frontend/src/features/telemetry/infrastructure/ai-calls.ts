import "server-only";
/**
 * AI call telemetry — the database side.
 *
 * `features/telemetry/domain/ai-call-format.ts` holds the pure rules (redaction, usage normalisation, DTO
 * mapping, validation). This module adds the table reads and writes:
 *
 *   recordAiCall      one append-only row per provider attempt, best-effort (never throws)
 *   getAiCalls        bounded, filtered, paginated summaries — never a body or a header
 *   getAiCallDetail   one call, fully redacted, bodies only when they were captured
 *   getAiCallAggregates  one GROUP BY per read, for the token/latency visualiser
 *   archiveAiCallsBefore retention: sets `archived_at`, never deletes
 *
 * Telemetry is not governance: nothing here writes to the audit trail's own tables, emits a
 * notification, or changes a provider response.
 */
import { and, asc, eq, isNull, like, lt, sql } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { aiCallArchiveCutoff, byteSize, extractUsage, guardWrite, hashBody, isAiCallStatus, isAiCallUsageSource, parseAiCallSettings, redactHeaders, safeErrorCategory, truncateBody, validateAiCallSettings, type AiCallObservabilitySettingsDTO, type AiCallPromptComponents, type AiCallWorkflow } from "../domain/ai-call-format";
import type { AiCallAttempt } from "../domain/ai-call-attempt";
import type { Provider } from "@/shared/model";
import { bodyRelPath, isBodyRelPath } from "./ai-call-body-format";
import { readBodyFile, resolveBlobRoot, writeBodyFile } from "./ai-call-bodies";
import { modelCostEnabled } from "@/features/delivery/server/harness-actions";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.telemetry.infrastructure.ai-calls");
/** One JSON row in `assistant_settings`, like `request_options` and `audit_retention`. */
export {
  getAiCalls,
  getAiCallTraceSpans,
  resolveAiCallTraceRunId,
  getAiCallDetail,
  getAiCallAggregates,
  AI_CALL_P95_SAMPLE,
} from "./ai-call-reads";

const SETTING_KEY = "ai_call_observability";
/** Rows a single retention pass hides per statement, matching the audit trail's chunking. */
export const AI_CALL_ARCHIVE_CHUNK = 500;

export * from "../domain/ai-call-format";
export type { AiCallAttempt } from "../domain/ai-call-attempt";

/* ---------- settings ---------- */

export async function getAiCallSettings(): Promise<AiCallObservabilitySettingsDTO> {
  const [row] = await db
    .select({ value: s.assistantSettings.value })
    .from(s.assistantSettings)
    .where(eq(s.assistantSettings.key, SETTING_KEY))
    .limit(1);
  return parseAiCallSettings(row?.value);
}

/** Writes a validated policy. Callers validate first; this only stores a known-good value. */
export async function saveAiCallSettings(input: AiCallObservabilitySettingsDTO): Promise<string | null> {
  const problem = validateAiCallSettings(input);
  if (problem) return problem;
  const value = JSON.stringify({
    captureBodies: input.captureBodies,
    maxBodyChars: Math.trunc(input.maxBodyChars),
    retentionDays: Math.trunc(input.retentionDays),
  });
  await db
    .insert(s.assistantSettings)
    .values({ key: SETTING_KEY, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: s.assistantSettings.key, set: { value, updatedAt: new Date() } });
  return null;
}

/* ---------- writer ---------- */

/** What `callProvider` knows about one attempt. Everything here is shaped, not raw. */

/**
 * Records one attempt. Never throws: a telemetry failure must not change a reply or an error
 * path, so the write is isolated and abandoned after the budget (ADR-04).
 *
 * Bodies are attached only when the operator opted in; the hash, byte sizes, redacted headers
 * and provider usage are recorded either way, so a call without bodies is still diagnosable.
 */
export async function recordAiCall(attempt: AiCallAttempt, onInserted?: (callId: string) => void): Promise<void> {
  const callId = crypto.randomUUID();
  const createdAt = new Date();
  const usage = extractUsage(attempt.provider, attempt.responseJson ?? null);
  await guardWrite(
    async (signal) => {
      const settings = await getAiCallSettings();
      if (signal.aborted) return;
      const requestBody = attempt.requestBody ?? null;
      const responseBody = attempt.responseBody ?? null;
      let storedRequest: string | null = null;
      let storedResponse: string | null = null;
      let truncated = false;
      let bodyStorage: "file" | "none" = "none";
      if (settings.captureBodies) {
        const request = truncateBody(requestBody, settings.maxBodyChars);
        const response = truncateBody(responseBody, settings.maxBodyChars);
        try {
          const meta = { callId, provider: attempt.provider, modelId: attempt.modelId, workflow: attempt.workflow };
          const reqRelPath = request.text === null ? null : bodyRelPath("request", createdAt, meta);
          const resRelPath = response.text === null ? null : bodyRelPath("response", createdAt, meta);
          if (signal.aborted) return;
          const results = await Promise.all([
            reqRelPath === null || request.text === null ? true : writeBodyFile(reqRelPath, request.text, signal),
            resRelPath === null || response.text === null ? true : writeBodyFile(resRelPath, response.text, signal),
          ]);
          if (signal.aborted) return;
          const wroteOk = results.every(Boolean);
          storedRequest = wroteOk ? reqRelPath : null;
          storedResponse = wroteOk ? resRelPath : null;
          bodyStorage = wroteOk ? "file" : "none";
        } catch (error) {
          log.error("ai_call_bodies", { detail: `[ai-call-bodies] ${error instanceof Error ? error.name : "Error"}` });
        }
        truncated = request.truncated || response.truncated;
      }

      const errorCategory =
        attempt.errorCategory ??
        (attempt.status === "success" ? null : safeErrorCategory(attempt.error, attempt.httpStatus ?? null));

      if (signal.aborted) return;
      await db.insert(s.aiCalls).values({
        callId,
        createdAt,
        provider: attempt.provider,
        modelId: attempt.modelId.slice(0, 160),
        workflow: attempt.workflow,
        delegationRunId: attempt.correlation?.delegationRunId ?? null,
        agentTaskId: attempt.correlation?.agentTaskId ?? null,
        runId: attempt.correlation?.runId ?? null,
        actorId: attempt.actorId,
        actorName: attempt.actorName.slice(0, 160),
        status: attempt.status,
        errorCategory,
        latencyMs: Math.max(0, Math.round(attempt.latencyMs)),
        providerRequestId: usage.providerRequestId,
        endpointBaseUrl: attempt.endpoint?.baseUrl.slice(0, 300) ?? null,
        endpointPath: attempt.endpoint?.path.slice(0, 600) ?? null,
        endpointMethod: attempt.endpoint?.method.slice(0, 10) ?? null,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        cacheReadTokens: usage.cacheReadTokens,
        cacheCreationTokens: usage.cacheCreationTokens,
        totalTokens: usage.totalTokens,
        usageSource: usage.usageSource,
        usageRawJson: usage.usageRaw,
        requestBytes: byteSize(requestBody),
        responseBytes: byteSize(responseBody),
        requestHash: requestBody ? hashBody(requestBody) : "",
        responseHash: responseBody ? hashBody(responseBody) : "",
        requestHeadersJson: redactHeaders(attempt.requestHeaders ?? null, "request"),
        responseHeadersJson: redactHeaders(attempt.responseHeaders ?? null, "response"),
        requestBody: storedRequest,
        responseBody: storedResponse,
        bodyStorage,
        bodyCaptured: bodyStorage === "file",
        bodyTruncated: truncated,
        promptComponentsJson: attempt.promptComponents ?? null,
      });
      try { onInserted?.(callId); } catch { /* correlation never affects the audit write */ }
    },
    { timeoutMs: attempt.writeBudgetMs },
  );

  // Phase 3E (WP-E2/E3): observational estimate + idempotent posting, strictly after the
  // telemetry row exists and strictly behind the exact-literal flag. With the flag off this
  // is one environment read — no import, no query, byte-identical legacy behaviour.
  if (modelCostEnabled()) {
    const { postCostForCall } = await import("@/features/delivery/server/harness-actions");
    await guardWrite(
      () =>
        postCostForCall(db, {
          callId,
          provider: attempt.provider,
          modelId: attempt.modelId.slice(0, 160),
          usageSource: usage.usageSource,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          correlation: attempt.correlation ?? null,
        }),
      { label: "cost-posting" },
    );
  }
}

/**
 * Records a call that never left the building because the model's provider had no key.
 *
 * This is deliberately separate from `callProvider`: the callers already skip the request in
 * that case, and silently omitting it would hide a real operational fact — a bot assigned to a
 * model the workspace cannot reach. `latencyMs` is 0 because nothing was sent, and the safe
 * category is `no_key`, so it can never be mistaken for a provider failure.
 */
export async function recordNoKeyAiCall(input: {
  provider: Provider;
  modelId: string;
  workflow: AiCallWorkflow;
  actorId: number | null;
  actorName: string;
  promptComponents?: AiCallPromptComponents | null;
  correlation?: AiCallAttempt["correlation"];
}): Promise<void> {
  await guardWrite(async () => {
    await db.insert(s.aiCalls).values({
      callId: crypto.randomUUID(),
      createdAt: new Date(),
      provider: input.provider,
      modelId: input.modelId.slice(0, 160),
      workflow: input.workflow,
      delegationRunId: input.correlation?.delegationRunId ?? null,
      agentTaskId: input.correlation?.agentTaskId ?? null,
      runId: input.correlation?.runId ?? null,
      actorId: input.actorId,
      actorName: input.actorName.slice(0, 160),
      status: "error",
      errorCategory: "no_key",
      latencyMs: 0,
      usageSource: "missing",
      bodyStorage: "none",
      bodyCaptured: false,
      bodyTruncated: false,
      promptComponentsJson: input.promptComponents ?? null,
    });
  });
}

/* ---------- loaders ---------- */

/** The list columns only, so a summary can never carry a body by accident. */
export async function archiveAiCallsBefore(cutoff: Date): Promise<number> {
  let hidden = 0;
  for (;;) {
    const rows = await db
      .select({ id: s.aiCalls.id })
      .from(s.aiCalls)
      .where(and(lt(s.aiCalls.createdAt, cutoff), isNull(s.aiCalls.archivedAt)))
      .orderBy(asc(s.aiCalls.id))
      .limit(AI_CALL_ARCHIVE_CHUNK);
    if (!rows.length) break;
    const ids = rows.map((row) => row.id);
    const updated = await db
      .update(s.aiCalls)
      .set({ archivedAt: new Date() })
      .where(and(sql`${s.aiCalls.id} in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`, isNull(s.aiCalls.archivedAt)))
      .returning({ id: s.aiCalls.id });
    hidden += updated.length;
    if (rows.length < AI_CALL_ARCHIVE_CHUNK) break;
  }
  return hidden;
}

/** How many rows the current policy would hide, so a run can be previewed before it happens. */
export async function countAiCallsOutsideWindow(retentionDays: number, now = new Date()): Promise<number> {
  const cutoff = aiCallArchiveCutoff(retentionDays, now);
  if (!cutoff) return 0;
  const [row] = await db
    .select({ n: sql<number>`count(*)` })
    .from(s.aiCalls)
    .where(and(lt(s.aiCalls.createdAt, cutoff), isNull(s.aiCalls.archivedAt)));
  return Number(row?.n ?? 0);
}

/* ---------- archive-only body reconciliation ---------- */

export interface AiCallBodyReconciliationReport {
  checkedFiles: number;
  missing: number;
  unreadable: number;
  tampered: number;
  unreferenced: number;
  skipped: number;
  details: { path: string; state: "missing" | "unreadable" | "tampered" | "unreferenced" | "skipped"; callId?: string }[];
}

/**
 * Read-only integrity report. Distinguishes absent rows/files from unreadable or hash-mismatched
 * bodies and lists unreferenced files. Archive means visibility only: this never deletes a file.
 */
export async function reconcileAiCallBodies(options: { maxDetails?: number; maxFiles?: number } = {}): Promise<AiCallBodyReconciliationReport> {
  const { lstat, readdir } = await import("node:fs/promises");
  const path = await import("node:path");
  const root = resolveBlobRoot();
  const report: AiCallBodyReconciliationReport = { checkedFiles: 0, missing: 0, unreadable: 0, tampered: 0, unreferenced: 0, skipped: 0, details: [] };
  if (!root) {
    report.skipped = 1;
    return report;
  }
  const rows = await db.select({ callId: s.aiCalls.callId, requestBody: s.aiCalls.requestBody, responseBody: s.aiCalls.responseBody, requestHash: s.aiCalls.requestHash, responseHash: s.aiCalls.responseHash, truncated: s.aiCalls.bodyTruncated }).from(s.aiCalls).limit(100_000);
  const maxDetails = Math.max(1, Math.min(1000, options.maxDetails ?? 200));
  const maxFiles = Math.max(1, Math.min(1_000_000, options.maxFiles ?? 100_000));
  const add = (relPath: string, state: AiCallBodyReconciliationReport["details"][number]["state"], callId?: string) => {
    report[state]++;
    if (report.details.length < maxDetails) report.details.push({ path: relPath, state, ...(callId ? { callId } : {}) });
  };
  const references = new Map<string, { hash: string; callId: string; truncated: boolean }>();
  for (const row of rows) {
    for (const [relPath, hash] of [[row.requestBody, row.requestHash], [row.responseBody, row.responseHash]] as const) {
      if (relPath && isBodyRelPath(relPath)) references.set(relPath, { hash, callId: row.callId, truncated: row.truncated });
      if (!relPath || report.missing + report.unreadable + report.tampered + report.skipped >= maxFiles) continue;
      report.checkedFiles++;
      if (!isBodyRelPath(relPath)) { add(relPath, "unreadable", row.callId); continue; }
      try {
        const full = path.resolve(root, relPath);
        const info = await lstat(full);
        if (info.isSymbolicLink() || !info.isFile()) { add(relPath, "unreadable", row.callId); continue; }
        const body = await readBodyFile(relPath);
        if (body === null) add(relPath, "unreadable", row.callId);
        else if (!row.truncated && hash && hashBody(body) !== hash) add(relPath, "tampered", row.callId);
      } catch { add(relPath, "missing", row.callId); }
    }
  }
  if (!root || report.checkedFiles >= maxFiles) return report;
  const walk = async (dir: string): Promise<void> => {
    if (report.checkedFiles >= maxFiles) return;
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { report.skipped++; return; }
    for (const entry of entries) {
      if (report.checkedFiles >= maxFiles) return;
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) { add(path.relative(root, full), "unreferenced"); continue; }
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith(".dat")) {
        const relPath = path.relative(root, full).split(path.sep).join("/");
        if (!references.has(relPath)) add(relPath, "unreferenced");
      }
    }
  };
  await walk(root);
  return report;
}

/* ---------- harness wiring ---------- */

/**
 * The default workflow when a call site forgets to name one. Recorded rather than guessed so a
 * gap is visible in the data instead of silently relabelled.
 */
export const AI_CALL_DEFAULT_WORKFLOW: AiCallWorkflow = "chat";

export { isAiCallStatus, isAiCallUsageSource };
