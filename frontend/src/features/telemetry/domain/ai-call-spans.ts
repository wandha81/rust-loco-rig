/**
 * Pure console projections for `ai_call_spans` (Design B trace view).
 *
 * No persistence here: the rows arrive from the insert-only repository through
 * `@/lib/ai-calls`, so this module stays import-free and unit-testable. Everything
 * it emits is bounded — display rows are capped and derived only from the already
 * allow-listed span columns; no prompt, message or argument content exists in them.
 */

/** Console projection of one `ai_call_spans` row (structural: drizzle rows fit directly). */
export interface AiCallSpanDTO {
  spanId: string;
  traceId: string;
  parentSpanId: string | null;
  kind: string;
  name: string;
  startedAt: number;
  durationMs: number;
  status: string;
  attrsJson: Record<string, string | number | boolean> | null;
  callId: string | null;
  workflow: string | null;
  runId: string | null;
  agentTaskId: string | null;
  delegationRunId: string | null;
}

/** Children per trace rendered by the waterfall; the rest are summarised, not shown. */
export const AI_CALL_SPAN_DISPLAY_LIMIT = 150;

export interface AiCallSpanWaterfallRow {
  spanId: string;
  parentSpanId: string | null;
  kind: AiCallSpanDTO["kind"];
  name: string;
  status: AiCallSpanDTO["status"];
  /** Nesting depth from the trace root (0 = root); detached rows sit at depth 0. */
  depth: number;
  /** Percent offsets within the trace window, each clamped to [0, 100]. */
  startPct: number;
  widthPct: number;
  durationMs: number;
  callId: string | null;
}

export interface AiCallSpanWaterfall {
  rows: AiCallSpanWaterfallRow[];
  /** Rows withheld by the display cap. */
  hidden: number;
  traceStartedAt: number;
  traceDurationMs: number;
}

/**
 * Builds the bounded waterfall: depth from parent links, timing as percentages of
 * the observed trace window, display rows capped at `AI_CALL_SPAN_DISPLAY_LIMIT`.
 * Unknown parents are treated as roots so a missing callback never breaks layout.
 */
export function buildSpanWaterfall(spans: readonly AiCallSpanDTO[]): AiCallSpanWaterfall {
  if (!spans.length) return { rows: [], hidden: 0, traceStartedAt: 0, traceDurationMs: 0 };
  const byId = new Map(spans.map((span) => [span.spanId, span]));
  const children = new Map<string, AiCallSpanDTO[]>();
  for (const span of spans) {
    const parent = span.parentSpanId && byId.has(span.parentSpanId) ? span.parentSpanId : "";
    const bucket = children.get(parent);
    if (bucket) bucket.push(span);
    else children.set(parent, [span]);
  }
  const traceStartedAt = Math.min(...spans.map((span) => span.startedAt));
  const traceEndsAt = Math.max(...spans.map((span) => span.startedAt + Math.max(0, span.durationMs)));
  const traceDurationMs = Math.max(1, traceEndsAt - traceStartedAt);

  const rows: AiCallSpanWaterfallRow[] = [];
  const walk = (parentSpanId: string, depth: number) => {
    const bucket = (children.get(parentSpanId) ?? []).slice().sort((a, b) => a.startedAt - b.startedAt || a.spanId.localeCompare(b.spanId));
    for (const span of bucket) {
      if (rows.length >= AI_CALL_SPAN_DISPLAY_LIMIT) return;
      const offset = span.startedAt - traceStartedAt;
      const startPct = Math.min(100, Math.max(0, (offset / traceDurationMs) * 100));
      const widthPct = Math.min(100 - startPct, Math.max(0.5, (Math.max(0, span.durationMs) / traceDurationMs) * 100));
      rows.push({
        spanId: span.spanId,
        parentSpanId: span.parentSpanId,
        kind: span.kind,
        name: span.name,
        status: span.status,
        depth: Math.min(depth, 8),
        startPct: Math.round(startPct * 10) / 10,
        widthPct: Math.round(widthPct * 10) / 10,
        durationMs: span.durationMs,
        callId: span.callId,
      });
      walk(span.spanId, depth + 1);
    }
  };
  walk("", 0);
  // Rows the cap (or a detached cycle) skipped are counted, not rendered.
  const hidden = Math.max(0, spans.length - rows.length);
  return { rows, hidden, traceStartedAt, traceDurationMs };
}
