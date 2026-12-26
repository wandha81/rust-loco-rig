import "server-only";
import { asc, sql } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import type { StoredSpanLike } from "../domain/span-adapter";

/** OTel span read model for the project cockpit TraceViewer (D6/D7). */
export async function loadOtelSpansForRun(runId: string, limit = 200): Promise<StoredSpanLike[]> {
  try {
    const rows = await db.select().from(s.otelSpans)
      .where(sql`json_extract(${s.otelSpans.attrsJson}, '$."rimora.delegation_run_id"') = ${runId}`)
      .orderBy(asc(s.otelSpans.startedAtMs))
      .limit(limit);
    return rows.map((row) => {
      let attributes: StoredSpanLike["attributes"] = {};
      try { attributes = JSON.parse(row.attrsJson) as StoredSpanLike["attributes"]; } catch { attributes = {}; }
      return {
        traceId: row.traceId, spanId: row.spanId, parentSpanId: row.parentSpanId, name: row.name,
        kind: row.kind, startNs: row.startNs, endNs: row.endNs, startedAtMs: row.startedAtMs,
        statusCode: row.statusCode, attributes,
      };
    });
  } catch { return []; }
}

export interface OtelCostByPhaseRow { phase: string; spans: number; costMinor: number; costUsd: number }

export function summarizeOtelCost(spans: readonly StoredSpanLike[]): OtelCostByPhaseRow[] {
  const groups = new Map<string, OtelCostByPhaseRow>();
  for (const span of spans) {
    if (span.attributes["gen_ai.operation.name"] !== "chat" && !span.name.startsWith("gen_ai.")) continue;
    const phase = typeof span.attributes["rimora.phase"] === "string" ? span.attributes["rimora.phase"] as string : "(none)";
    const row = groups.get(phase) ?? { phase, spans: 0, costMinor: 0, costUsd: 0 };
    row.spans += 1;
    row.costMinor += typeof span.attributes["rimora.cost_minor"] === "number" ? span.attributes["rimora.cost_minor"] as number : 0;
    row.costUsd += typeof span.attributes["rimora.cost_usd"] === "number" ? span.attributes["rimora.cost_usd"] as number : 0;
    groups.set(phase, row);
  }
  return [...groups.values()].sort((a, b) => a.phase.localeCompare(b.phase));
}
