/**
 * AI call read models (extracted from `ai-calls.ts`): bounded filtered
 * summaries, detail, trace-span lookups, and token/latency aggregates.
 */
import "server-only";
import { and, asc, desc, eq, gte, isNull, like, lte, sql } from "drizzle-orm";
import {db} from "@/platform/db/client";
import {findTraceRunId, getCallTraceSpans} from "@/platform/db/repositories/ai-call-spans";
import * as s from "@/platform/db/schema/index";
import { AI_CALL_PAGE_SIZE, hashBody, isAiCallWorkflow, toDetailDTO, toSummaryDTO, type AiCallAggregateDTO, type AiCallDetailDTO, type AiCallFilters, type AiCallPageDTO } from "../domain/ai-call-format";
import type { AiCallSpanDTO } from "../domain/ai-call-spans";
import { readBodyFile } from "./ai-call-bodies";

const SUMMARY_COLUMNS = {
  id: s.aiCalls.id, callId: s.aiCalls.callId, createdAt: s.aiCalls.createdAt, provider: s.aiCalls.provider,
  modelId: s.aiCalls.modelId, workflow: s.aiCalls.workflow, actorId: s.aiCalls.actorId, actorName: s.aiCalls.actorName,
  status: s.aiCalls.status, latencyMs: s.aiCalls.latencyMs, inputTokens: s.aiCalls.inputTokens,
  outputTokens: s.aiCalls.outputTokens, totalTokens: s.aiCalls.totalTokens, usageSource: s.aiCalls.usageSource,
  endpointBaseUrl: s.aiCalls.endpointBaseUrl, endpointPath: s.aiCalls.endpointPath, endpointMethod: s.aiCalls.endpointMethod,
  requestBytes: s.aiCalls.requestBytes, responseBytes: s.aiCalls.responseBytes, archivedAt: s.aiCalls.archivedAt,
} as const;

function whereFor(filters: AiCallFilters) {
  const clauses = [];
  if (filters.provider !== "all") clauses.push(eq(s.aiCalls.provider, filters.provider));
  if (filters.workflow !== "all") clauses.push(eq(s.aiCalls.workflow, filters.workflow));
  if (filters.status !== "all") clauses.push(eq(s.aiCalls.status, filters.status));
  if (filters.actorId !== null) clauses.push(eq(s.aiCalls.actorId, filters.actorId));
  if (filters.runId) clauses.push(eq(s.aiCalls.runId, filters.runId));
  if (filters.modelId) clauses.push(like(s.aiCalls.modelId, `%${filters.modelId}%`));
  if (filters.from) clauses.push(gte(s.aiCalls.createdAt, new Date(`${filters.from}T00:00:00.000Z`))); if (filters.to) clauses.push(lte(s.aiCalls.createdAt, new Date(`${filters.to}T23:59:59.999Z`)));
  if (filters.archived === "active") clauses.push(isNull(s.aiCalls.archivedAt));
  if (filters.archived === "archived") clauses.push(sql`${s.aiCalls.archivedAt} is not null`);
  return clauses.length ? and(...clauses) : undefined;
}

/**
 * One page of calls, newest first. Returns summaries only — bodies and headers are not
 * selected, so they cannot leak through this path regardless of what the caller renders.
 */

export async function getAiCalls(filters: AiCallFilters): Promise<AiCallPageDTO> {
  const pageSize = Math.min(100, Math.max(1, Math.trunc(filters.pageSize) || AI_CALL_PAGE_SIZE));
  const where = whereFor(filters);
  const [countRow] = await db.select({ n: sql<number>`count(*)` }).from(s.aiCalls).where(where);
  const total = Number(countRow?.n ?? 0);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, Math.trunc(filters.page) || 1), pages);
  const rows = await db
    .select(SUMMARY_COLUMNS)
    .from(s.aiCalls)
    .where(where)
    .orderBy(desc(s.aiCalls.createdAt), desc(s.aiCalls.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return { rows: rows.map(toSummaryDTO), total, page, pageSize, pages };
}

/** The bounded span tree of the trace that produced `callId` (empty when spans are off). */

export async function getAiCallTraceSpans(callId: string): Promise<{ traceId: string | null; spans: AiCallSpanDTO[] }> {
  const spans = (callId ?? "").trim() ? await getCallTraceSpans(callId.trim()) : [];
  return { traceId: spans[0]?.traceId ?? null, spans };
}
/** Resolves a console `traceId` filter to the run id its spans carry (null = no match). */

export async function resolveAiCallTraceRunId(traceId: string): Promise<string | null> {
  const id = (traceId ?? "").trim();
  return id ? findTraceRunId(id) : null;
}

/** One call in full. Returns null for an unknown id so the page can say so, not 500. */

export async function getAiCallDetail(callId: string): Promise<AiCallDetailDTO | null> {
  const id = (callId ?? "").trim();
  if (!id) return null;
  const [row] = await db.select().from(s.aiCalls).where(eq(s.aiCalls.callId, id)).limit(1);
  if (!row) return null;
  const dto = toDetailDTO(row);
  if (row.bodyStorage === "file") {
    const request = row.requestBody === null ? null : await readBodyFile(row.requestBody);
    const response = row.responseBody === null ? null : await readBodyFile(row.responseBody);
    // Complete captured bodies must still match their write-time hashes. Never serve tampered data.
    if (request !== null && !row.bodyTruncated && row.requestHash && hashBody(request) !== row.requestHash) {
      dto.requestBody = null;
      dto.bodyCaptured = false;
    } else {
      dto.requestBody = request;
    }
    if (response !== null && !row.bodyTruncated && row.responseHash && hashBody(response) !== row.responseHash) {
      dto.responseBody = null;
      dto.bodyCaptured = false;
    } else {
      dto.responseBody = response;
    }
  }
  return dto;
}

/**
 * Token, error and latency totals per provider/model/workflow.
 *
 * One `GROUP BY` (never N+1). p95 is computed in JS from a bounded latency sample per group,
 * because SQLite has no percentile aggregate; the sample is capped at
 * `AI_CALL_P95_SAMPLE` rows per group and the exact figure is reported as "p95 (sampled)" in
 * the UI. Token sums cover only the calls that reported usage, which `reported` states.
 */

export const AI_CALL_P95_SAMPLE = 200;

export async function getAiCallAggregates(filters: AiCallFilters): Promise<AiCallAggregateDTO[]> {
  const where = whereFor(filters);
  const groups = await db
    .select({
      provider: s.aiCalls.provider,
      modelId: s.aiCalls.modelId,
      workflow: s.aiCalls.workflow,
      calls: sql<number>`count(*)`,
      errors: sql<number>`coalesce(sum(case when ${s.aiCalls.status} = 'success' then 0 else 1 end), 0)`,
      inputTokens: sql<number>`coalesce(sum(${s.aiCalls.inputTokens}), 0)`,
      outputTokens: sql<number>`coalesce(sum(${s.aiCalls.outputTokens}), 0)`,
      cacheReadTokens: sql<number>`coalesce(sum(${s.aiCalls.cacheReadTokens}), 0)`,
      reported: sql<number>`coalesce(sum(case when ${s.aiCalls.usageSource} = 'provider' then 1 else 0 end), 0)`,
      avgLatencyMs: sql<number>`coalesce(avg(${s.aiCalls.latencyMs}), 0)`,
    })
    .from(s.aiCalls)
    .where(where)
    .groupBy(s.aiCalls.provider, s.aiCalls.modelId, s.aiCalls.workflow)
    .orderBy(desc(sql`count(*)`));

  // Bounded latency sample for the percentile, one query per group shape but capped rows.
  const latencies = await db
    .select({ provider: s.aiCalls.provider, modelId: s.aiCalls.modelId, workflow: s.aiCalls.workflow, latencyMs: s.aiCalls.latencyMs })
    .from(s.aiCalls)
    .where(where)
    .orderBy(asc(s.aiCalls.latencyMs))
    .limit(AI_CALL_P95_SAMPLE * Math.max(1, groups.length));
  const byGroup = new Map<string, number[]>();
  for (const row of latencies) {
    const key = `${row.provider}\u0000${row.modelId}\u0000${row.workflow}`;
    const list = byGroup.get(key) ?? [];
    if (list.length < AI_CALL_P95_SAMPLE) list.push(row.latencyMs);
    byGroup.set(key, list);
  }

  return groups.map((group) => {
    const list = byGroup.get(`${group.provider}\u0000${group.modelId}\u0000${group.workflow}`) ?? [];
    return {
      provider: group.provider as AiCallAggregateDTO["provider"],
      modelId: group.modelId,
      workflow: isAiCallWorkflow(group.workflow) ? group.workflow : "chat",
      calls: Number(group.calls),
      errors: Number(group.errors),
      inputTokens: Number(group.inputTokens),
      outputTokens: Number(group.outputTokens),
      cacheReadTokens: Number(group.cacheReadTokens),
      reported: Number(group.reported),
      avgLatencyMs: Math.round(Number(group.avgLatencyMs)),
      p95LatencyMs: percentile95(list),
    };
  });
}

function percentile95(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
  return sorted[index];
}

/* ---------- retention ---------- */

/**
 * Hides calls older than the cutoff. Retention is a view, never a purge: rows are updated with
 * `archived_at` and are still readable through the archived filter. Returns how many moved.
 */
