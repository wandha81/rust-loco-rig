/**
 * AgentPrism-compatible span adapter (ADR-0030 D6), implemented in-tree.
 *
 * The ADR pins `@arizeai/agentprism-core`'s `openTelemetrySpanAdapter`; that package
 * does not resolve on the public registry at implementation time, and the ADR itself
 * allows "copied-in" components. This module therefore provides the same contract
 * surface — `openTelemetrySpanAdapter.convertRawDocumentsToSpans(otlpJson)` producing a
 * span tree — with no new dependency, so a future drop-in AgentPrism viewer can consume
 * exactly the OTLP JSON the BFF stores. Pure: safe in client and server components.
 */

export interface ViewSpan {
  spanId: string;
  parentSpanId: string | null;
  traceId: string;
  name: string;
  kind: string;
  startMs: number;
  durationMs: number;
  status: string;
  attributes: Record<string, string | number | boolean | Array<string | number | boolean>>;
  children: ViewSpan[];
  depth: number;
  inputTokens: number | null;
  outputTokens: number | null;
  costMinor: number | null;
  costUsd: number | null;
  model: string | null;
  phase: string | null;
}

export interface StoredSpanLike {
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  name: string;
  kind: string;
  startNs: string;
  endNs: string;
  startedAtMs: number;
  statusCode: string;
  attributes: Record<string, string | number | boolean | Array<string | number | boolean>>;
}

function nsToMs(ns: string): number {
  try { return Number(BigInt(ns) / BigInt(1000000)); } catch { return 0; }
}

function buildTree(rows: StoredSpanLike[]): ViewSpan[] {
  const byId = new Map<string, ViewSpan>();
  for (const row of rows) {
    const attrs = row.attributes ?? {};
    const num = (key: string): number | null => (typeof attrs[key] === "number" ? (attrs[key] as number) : null);
    const str = (key: string): string | null => (typeof attrs[key] === "string" ? (attrs[key] as string) : null);
    const startMs = row.startedAtMs || nsToMs(row.startNs);
    let durationMs = 0;
    try { durationMs = Number((BigInt(row.endNs) - BigInt(row.startNs)) / BigInt(1000000)); } catch { durationMs = 0; }
    byId.set(row.spanId, {
      spanId: row.spanId, parentSpanId: row.parentSpanId, traceId: row.traceId,
      name: row.name, kind: row.kind, startMs, durationMs: Math.max(0, durationMs),
      status: row.statusCode, attributes: attrs, children: [], depth: 0,
      inputTokens: num("gen_ai.usage.input_tokens"), outputTokens: num("gen_ai.usage.output_tokens"),
      costMinor: num("rimora.cost_minor"), costUsd: num("rimora.cost_usd"),
      model: str("gen_ai.request.model"), phase: str("rimora.phase"),
    });
  }
  const roots: ViewSpan[] = [];
  for (const span of byId.values()) {
    const parent = span.parentSpanId ? byId.get(span.parentSpanId) : undefined;
    if (parent && parent !== span) parent.children.push(span);
    else roots.push(span);
  }
  const assignDepth = (span: ViewSpan, depth: number): void => {
    span.depth = depth;
    span.children.sort((a, b) => a.startMs - b.startMs);
    for (const child of span.children) assignDepth(child, depth + 1);
  };
  roots.sort((a, b) => a.startMs - b.startMs);
  for (const root of roots) assignDepth(root, 0);
  return roots;
}

/** OTLP JSON leaf value -> plain scalar/array (content keys are already sanitized server-side). */
function otlpLeaf(value: unknown): string | number | boolean | Array<string | number | boolean> | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (typeof record.stringValue === "string") return record.stringValue;
  if (record.intValue !== undefined) { const n = Number(record.intValue); return Number.isFinite(n) ? n : null; }
  if (typeof record.doubleValue === "number") return record.doubleValue;
  if (typeof record.boolValue === "boolean") return record.boolValue;
  const arrayValues = (record.arrayValue && typeof record.arrayValue === "object")
    ? (record.arrayValue as Record<string, unknown>).values : undefined;
  if (Array.isArray(arrayValues)) {
    const out: Array<string | number | boolean> = [];
    for (const item of arrayValues) {
      const clean = otlpLeaf(item);
      if (typeof clean === "string" || typeof clean === "number" || typeof clean === "boolean") out.push(clean);
    }
    return out;
  }
  return null;
}

export const openTelemetrySpanAdapter = Object.freeze({
  /** Stored rows -> span tree (the path the cockpit TraceViewer uses). */
  convertStoredSpansToTree(rows: readonly StoredSpanLike[]): ViewSpan[] {
    return buildTree([...rows]);
  },
  /** Raw OTLP/JSON -> span tree (the AgentPrism contract shape). */
  convertRawDocumentsToSpans(otlpJson: unknown): ViewSpan[] {
    const rows: StoredSpanLike[] = [];
    const resources = (otlpJson && typeof otlpJson === "object" && Array.isArray((otlpJson as Record<string, unknown>).resourceSpans))
      ? (otlpJson as Record<string, unknown>).resourceSpans as Array<Record<string, unknown>> : [];
    for (const resource of resources) {
      const scopes = Array.isArray(resource.scopeSpans) ? resource.scopeSpans : [];
      for (const scope of scopes) {
        const spans = Array.isArray((scope as Record<string, unknown>).spans) ? (scope as Record<string, unknown>).spans as Array<Record<string, unknown>> : [];
        for (const span of spans) {
          const attributes: StoredSpanLike["attributes"] = {};
          if (Array.isArray(span.attributes)) {
            for (const entry of span.attributes) {
              if (entry && typeof entry === "object" && typeof (entry as Record<string, unknown>).key === "string") {
                const clean = otlpLeaf((entry as Record<string, unknown>).value);
                if (clean !== null) attributes[(entry as Record<string, unknown>).key as string] = clean;
              }
            }
          }
          const startNs = typeof span.startTimeUnixNano === "string" ? span.startTimeUnixNano : "0";
          rows.push({
            traceId: typeof span.traceId === "string" ? span.traceId : "",
            spanId: typeof span.spanId === "string" ? span.spanId : "",
            parentSpanId: typeof span.parentSpanId === "string" ? span.parentSpanId : null,
            name: typeof span.name === "string" ? span.name : "(unnamed)",
            kind: typeof span.kind === "number" ? String(span.kind) : "internal",
            startNs,
            endNs: typeof span.endTimeUnixNano === "string" ? span.endTimeUnixNano : startNs,
            startedAtMs: nsToMs(startNs),
            statusCode: "unset",
            attributes,
          });
        }
      }
    }
    return buildTree(rows);
  },
});

/** Stored rows -> OTLP JSON, assembled with no transformation beyond encoding (ADR-0030 §3.7). */
export function storedSpansToOtlpJson(rows: readonly StoredSpanLike[]): Record<string, unknown> {
  const encode = (value: string | number | boolean | Array<string | number | boolean>): Record<string, unknown> => {
    if (typeof value === "string") return { stringValue: value };
    if (typeof value === "boolean") return { boolValue: value };
    if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
    return Number.isInteger(value) ? { intValue: String(value) } : { doubleValue: value };
  };
  return {
    resourceSpans: [{
      resource: { attributes: [{ key: "service.name", value: { stringValue: "rimora-bff" } }] },
      scopeSpans: [{
        scope: { name: "rimora" },
        spans: rows.map((row) => ({
          traceId: row.traceId, spanId: row.spanId, parentSpanId: row.parentSpanId ?? "",
          name: row.name, kind: 0, startTimeUnixNano: row.startNs, endTimeUnixNano: row.endNs,
          attributes: Object.entries(row.attributes).map(([key, value]) => ({ key, value: encode(value) })),
        })),
      }],
    }],
  };
}
