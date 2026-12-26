import "server-only";
import { asc, eq, gte } from "drizzle-orm";
import type { ReadableSpan, SpanExporter } from "@opentelemetry/sdk-trace-base";
import { ExportResultCode, type ExportResult } from "@opentelemetry/core";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { sanitizeSpanAttributes, type SpanAttributeValue } from "./semconv";

/**
 * D5: `SqliteSpanStore` — the single persistence path for spans. Both the in-process
 * exporter (single provider pipeline) and the OTLP/HTTP ingest route write through
 * `persistSpanRows`, so stored form is identical no matter where a span was born.
 * Append-only: inserts use `ON CONFLICT DO NOTHING` on (trace_id, span_id); there is
 * deliberately no update/delete writer, and DB triggers abort any other attempt.
 */

export interface SpanRowInput {
  traceId: string;
  spanId: string;
  parentSpanId?: string | null;
  name: string;
  kind: string;
  startNs: string;
  endNs: string;
  statusCode: string;
  attributes: Record<string, unknown>;
  resource?: Record<string, unknown>;
  scopeName?: string | null;
}

const MAX_SPANS_PER_BATCH = 1000;
const HEX = /^[0-9a-f]{16,64}$/i;
const KIND_NAMES: Record<number, string> = { 0: "internal", 1: "server", 2: "client", 3: "producer", 4: "consumer" };
const STATUS_NAMES: Record<number, string> = { 0: "unset", 1: "ok", 2: "error" };

function hrTimeToNs(hrTime: readonly [number, number]): string {
  return (BigInt(hrTime[0]) * BigInt(1000000000) + BigInt(hrTime[1])).toString();
}

export function readableSpanToRow(span: ReadableSpan): SpanRowInput {
  const resourceAttrs: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(span.resource.attributes)) {
    if (key === "service.name" || key === "service.version") resourceAttrs[key] = value;
  }
  return {
    traceId: span.spanContext().traceId,
    spanId: span.spanContext().spanId,
    parentSpanId: span.parentSpanContext?.spanId ?? null,
    name: span.name.slice(0, 200),
    kind: KIND_NAMES[span.kind] ?? "internal",
    startNs: hrTimeToNs(span.startTime),
    endNs: hrTimeToNs(span.endTime),
    statusCode: STATUS_NAMES[span.status.code] ?? "unset",
    attributes: sanitizeSpanAttributes(span.attributes as Record<string, unknown>),
    resource: resourceAttrs,
    scopeName: span.instrumentationScope?.name ?? null,
  };
}

/** Bounded, D8-sanitized insert. Returns accepted rows; duplicates are silently ignored (idempotent export). */
export async function persistSpanRows(rows: readonly SpanRowInput[]): Promise<number> {
  const bounded = rows.slice(0, MAX_SPANS_PER_BATCH);
  if (!bounded.length) return 0;
  const values = bounded
    .filter((row) => HEX.test(row.traceId) && HEX.test(row.spanId) && row.name.trim())
    .map((row) => {
      const startNs = /^\d+$/.test(row.startNs) ? row.startNs : "0";
      return {
        traceId: row.traceId.toLowerCase(),
        spanId: row.spanId.toLowerCase(),
        parentSpanId: row.parentSpanId ? row.parentSpanId.toLowerCase().slice(0, 64) : null,
        name: row.name.slice(0, 200),
        kind: row.kind.slice(0, 32) || "internal",
        startNs,
        endNs: /^\d+$/.test(row.endNs) ? row.endNs : startNs,
        startedAtMs: Number(BigInt(startNs) / BigInt(1000000)),
        statusCode: row.statusCode.slice(0, 32) || "unset",
        attrsJson: JSON.stringify(sanitizeSpanAttributes(row.attributes)),
        resourceJson: JSON.stringify(sanitizeSpanAttributes(row.resource ?? {})),
        scopeName: row.scopeName?.slice(0, 120) ?? null,
      };
    });
  if (!values.length) return 0;
  await db.insert(s.otelSpans).values(values).onConflictDoNothing();
  return values.length;
}

/** In-process exporter used by the single provider's BatchSpanProcessor (D1/D5). */
export class SqliteSpanExporter implements SpanExporter {
  export(spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void {
    void persistSpanRows(spans.map(readableSpanToRow))
      .then(() => resultCallback({ code: ExportResultCode.SUCCESS }))
      .catch(() => resultCallback({ code: ExportResultCode.FAILED, error: new Error("sqlite span persist failed") }));
  }
  shutdown(): Promise<void> { return Promise.resolve(); }
  forceFlush(): Promise<void> { return Promise.resolve(); }
}

/* ------------------------------- OTLP/HTTP JSON ingest (D5) ------------------------------ */

function otlpValue(value: unknown): SpanAttributeValue | SpanAttributeValue[] | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (typeof record.stringValue === "string") return record.stringValue;
  if (record.intValue !== undefined) {
    const parsed = typeof record.intValue === "string" ? Number(record.intValue) : Number(record.intValue);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof record.doubleValue === "number") return record.doubleValue;
  if (typeof record.boolValue === "boolean") return record.boolValue;
  const arrayValues = (record.arrayValue && typeof record.arrayValue === "object")
    ? (record.arrayValue as Record<string, unknown>).values : undefined;
  if (Array.isArray(arrayValues)) {
    const out: SpanAttributeValue[] = [];
    for (const item of arrayValues.slice(0, 8)) {
      const clean = otlpValue(item);
      if (typeof clean === "string" || typeof clean === "number" || typeof clean === "boolean") out.push(clean);
    }
    return out;
  }
  return null; // kvlist/nested values are dropped, never stored.
}

function otlpAttributes(raw: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!Array.isArray(raw)) return out;
  for (const entry of raw.slice(0, 128)) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.key !== "string") continue;
    const value = otlpValue(record.value);
    if (value !== null) out[record.key] = value;
  }
  return out;
}

export interface OtlpBatchResult {
  accepted: number;
  rejected: number;
}

/**
 * Persist an OTLP/JSON traces body (`resourceSpans[].scopeSpans[].spans[]`).
 * Malformed spans are rejected and counted, never partially trusted; content-bearing
 * attributes are dropped by the same D8 sanitizer as in-process spans.
 */
export async function persistOtlpBatch(body: unknown): Promise<OtlpBatchResult> {
  const rows: SpanRowInput[] = [];
  let rejected = 0;
  const resources = (body && typeof body === "object" && Array.isArray((body as Record<string, unknown>).resourceSpans))
    ? (body as Record<string, unknown>).resourceSpans as Array<Record<string, unknown>>
    : [];
  for (const resource of resources.slice(0, 64)) {
    const resourceAttrs = otlpAttributes(resource.resource && typeof resource.resource === "object"
      ? (resource.resource as Record<string, unknown>).attributes : undefined);
    const scopes = Array.isArray(resource.scopeSpans) ? resource.scopeSpans : [];
    for (const scope of scopes.slice(0, 64)) {
      if (!scope || typeof scope !== "object") continue;
      const scopeRecord = scope as Record<string, unknown>;
      const scopeName = typeof (scopeRecord.scope as Record<string, unknown> | undefined)?.name === "string"
        ? (scopeRecord.scope as Record<string, unknown>).name as string : null;
      const spans = Array.isArray(scopeRecord.spans) ? scopeRecord.spans : [];
      for (const raw of spans.slice(0, MAX_SPANS_PER_BATCH)) {
        if (rows.length - rejected >= MAX_SPANS_PER_BATCH) { rejected += 1; continue; }
        if (!raw || typeof raw !== "object") { rejected += 1; continue; }
        const span = raw as Record<string, unknown>;
        const traceId = typeof span.traceId === "string" ? span.traceId : "";
        const spanId = typeof span.spanId === "string" ? span.spanId : "";
        const name = typeof span.name === "string" ? span.name : "";
        if (!HEX.test(traceId) || !HEX.test(spanId) || !name.trim()) { rejected += 1; continue; }
        const status = (span.status && typeof span.status === "object") ? span.status as Record<string, unknown> : {};
        rows.push({
          traceId,
          spanId,
          parentSpanId: typeof span.parentSpanId === "string" && HEX.test(span.parentSpanId) ? span.parentSpanId : null,
          name,
          kind: KIND_NAMES[typeof span.kind === "number" ? span.kind : 0] ?? "internal",
          startNs: typeof span.startTimeUnixNano === "string" ? span.startTimeUnixNano : "0",
          endNs: typeof span.endTimeUnixNano === "string" ? span.endTimeUnixNano : typeof span.startTimeUnixNano === "string" ? span.startTimeUnixNano : "0",
          statusCode: STATUS_NAMES[typeof status.code === "number" ? status.code : 0] ?? "unset",
          attributes: otlpAttributes(span.attributes),
          resource: resourceAttrs,
          scopeName,
        });
      }
    }
  }
  const accepted = await persistSpanRows(rows);
  return { accepted, rejected: rejected + Math.max(0, rows.length - accepted) };
}

/* ------------------------------------- Read paths (D6/D7) ----------------------------------- */

export interface StoredSpan {
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  name: string;
  kind: string;
  startNs: string;
  endNs: string;
  startedAtMs: number;
  statusCode: string;
  attributes: Record<string, SpanAttributeValue | SpanAttributeValue[]>;
  scopeName: string | null;
}

function toStored(row: typeof s.otelSpans.$inferSelect): StoredSpan {
  let attributes: Record<string, SpanAttributeValue | SpanAttributeValue[]> = {};
  try { attributes = JSON.parse(row.attrsJson) as Record<string, SpanAttributeValue | SpanAttributeValue[]>; } catch { attributes = {}; }
  return {
    traceId: row.traceId, spanId: row.spanId, parentSpanId: row.parentSpanId, name: row.name, kind: row.kind,
    startNs: row.startNs, endNs: row.endNs, startedAtMs: row.startedAtMs, statusCode: row.statusCode,
    attributes, scopeName: row.scopeName,
  };
}

export async function listStoredSpansSince(sinceMs: number, limit = 5000): Promise<StoredSpan[]> {
  const rows = await db.select().from(s.otelSpans)
    .where(gte(s.otelSpans.startedAtMs, sinceMs))
    .orderBy(asc(s.otelSpans.startedAtMs))
    .limit(Math.min(Math.max(limit, 1), 5000));
  return rows.map(toStored);
}

export async function listSpansByTrace(traceId: string, limit = 500): Promise<StoredSpan[]> {
  if (!HEX.test(traceId)) return [];
  const rows = await db.select().from(s.otelSpans)
    .where(eq(s.otelSpans.traceId, traceId.toLowerCase()))
    .orderBy(asc(s.otelSpans.startedAtMs))
    .limit(limit);
  return rows.map(toStored);
}

export interface CostSummaryRow {
  phase: string;
  model: string;
  provider: string;
  spans: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  costMinor: number;
  costUsd: number;
  currency: string;
}

/**
 * D7 aggregates. ADR-0030 §3.8 expresses this as SQL `json_extract(...) GROUP BY`;
 * over the bounded SQLite POC window the same totals are aggregated here from the
 * sanitized attribute bags (identical result, portable across libSQL/Turso, and the
 * computation is unit-testable without SQL string surgery). Currency follows the
 * pricing row: IDR totals land in `costMinor`, USD totals additionally in `costUsd`.
 */
export async function costSummarySince(sinceMs: number): Promise<CostSummaryRow[]> {
  const spans = await listStoredSpansSince(sinceMs, 5000);
  const groups = new Map<string, CostSummaryRow>();
  const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);
  for (const span of spans) {
    const attrs = span.attributes;
    if (attrs["gen_ai.operation.name"] !== "chat" && !span.name.startsWith("gen_ai.")) continue;
    const phase = typeof attrs["rimora.phase"] === "string" ? attrs["rimora.phase"] : "(none)";
    const model = typeof attrs["gen_ai.request.model"] === "string" ? attrs["gen_ai.request.model"] : "(unknown)";
    const provider = typeof attrs["gen_ai.provider.name"] === "string" ? attrs["gen_ai.provider.name"] : "(unknown)";
    const key = `${phase}\u0000${model}\u0000${provider}`;
    const row = groups.get(key) ?? { phase, model, provider, spans: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costMinor: 0, costUsd: 0, currency: typeof attrs["rimora.cost_currency"] === "string" ? attrs["rimora.cost_currency"] : "" };
    row.spans += 1;
    row.inputTokens += num(attrs["gen_ai.usage.input_tokens"]);
    row.outputTokens += num(attrs["gen_ai.usage.output_tokens"]);
    row.cacheReadTokens += num(attrs["gen_ai.usage.cache_read.input_tokens"]);
    row.costMinor += num(attrs["rimora.cost_minor"]);
    row.costUsd += num(attrs["rimora.cost_usd"]);
    groups.set(key, row);
  }
  return [...groups.values()].sort((a, b) => b.costMinor + b.costUsd * 100 - (a.costMinor + a.costUsd * 100));
}

/** EvalFeed (D7 extension): bounded, human-approved proposals only — never auto-applied. */
export interface PolicyProposal {
  kind: "cache_miss" | "cost_spike" | "breaker_frequency";
  summary: string;
  requiresHumanApproval: true;
}

export function proposePolicyChanges(input: { rows: CostSummaryRow[]; breakerCounts?: Record<string, number> }): PolicyProposal[] {
  const proposals: PolicyProposal[] = [];
  for (const row of input.rows) {
    const total = row.inputTokens + row.outputTokens;
    if (total >= 50_000 && row.cacheReadTokens === 0) {
      proposals.push({ kind: "cache_miss", summary: `Model ${row.model} (${row.phase}) burned ${total} tokens with zero cache reads; review prompt-cache routing.`, requiresHumanApproval: true });
    }
  }
  for (const [breaker, count] of Object.entries(input.breakerCounts ?? {})) {
    if (count >= 3) {
      proposals.push({ kind: "breaker_frequency", summary: `Breaker ${breaker} fired ${count} times; consider threshold tuning (human-approved).`, requiresHumanApproval: true });
    }
  }
  return proposals.slice(0, 12);
}
