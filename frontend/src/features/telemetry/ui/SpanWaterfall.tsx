import { Chip, type Tone } from "@/components/ui";
import { buildSpanWaterfall, type AiCallSpanDTO } from "@/features/telemetry/domain/ai-call-spans";

/** Design B T2: the bounded span waterfall rendered inside the existing call `DetailPanel`. */

const KIND_TONE: Record<string, Tone> = { chain: "lake", llm: "mint", tool: "plum" };
const KIND_BAR: Record<string, string> = { chain: "bg-accent", llm: "bg-primary", tool: "bg-secondary" };
const STATUS_TONE: Record<string, Tone> = { ok: "neutral", error: "clay", cancelled: "sun" };
const STATUS_LABEL: Record<string, string> = { ok: "ok", error: "error", cancelled: "cancelled" };

export function SpanWaterfall({
  spans,
  callHref,
  selectedCallId,
}: {
  spans: readonly AiCallSpanDTO[];
  /** Builds the console's own `?call=` link for an audited span (same route, same filters). */
  callHref: (callId: string) => string;
  selectedCallId: string | null;
}) {
  const waterfall = buildSpanWaterfall(spans);
  if (!spans.length) {
    return (
      <section className="card mt-4 p-4">
        <h2 className="text-sm font-semibold">Trace waterfall</h2>
        <p className="mt-1 text-[11px] text-ink-3">
          No spans for this call — the trace flag is off, or the call never reached a graph.
        </p>
      </section>
    );
  }
  return (
    <section className="card mt-4 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Trace waterfall</h2>
        <p className="text-[11px] text-ink-3">
          {waterfall.rows.length} of {spans.length} spans · {waterfall.traceDurationMs} ms window
        </p>
      </div>
      <div className="mt-3 grid gap-1">
        {waterfall.rows.map((row) => (
          <div
            key={row.spanId}
            className="flex items-center gap-2 text-[11px]"
            style={{ paddingLeft: `${row.depth * 12}px` }}
          >
            <Chip tone={KIND_TONE[row.kind] ?? "neutral"}>{row.kind}</Chip>
            <span className="w-40 shrink-0 truncate font-medium" title={row.name}>
              {row.name}
            </span>
            <div className="relative h-2 min-w-16 flex-1 rounded-full bg-base-200" aria-hidden="true">
              <div
                className={`absolute inset-y-0 left-0 rounded-full ${KIND_BAR[row.kind] ?? "bg-primary"}`}
                style={{ width: `${Math.max(row.widthPct, 1)}%`, marginLeft: `${row.startPct}%` }}
              />
            </div>
            <span className="w-16 shrink-0 text-right tabular-nums text-ink-3">{row.durationMs} ms</span>
            <span className="w-16 shrink-0">
              <Chip tone={STATUS_TONE[row.status] ?? "neutral"}>{STATUS_LABEL[row.status] ?? row.status}</Chip>
            </span>
            {row.callId ? (
              <a
                href={callHref(row.callId)}
                className={`shrink-0 text-[11px] underline ${row.callId === selectedCallId ? "text-mint-800" : "text-lake-800 hover:text-mint-800"}`}
              >
                {row.callId === selectedCallId ? "this call" : "audit row"}
              </a>
            ) : (
              <span className="w-16 shrink-0 text-[11px] text-ink-3">—</span>
            )}
          </div>
        ))}
      </div>
      {waterfall.hidden > 0 && (
        <p className="mt-2 text-[11px] text-ink-3">
          {waterfall.hidden} further span{waterfall.hidden === 1 ? "" : "s"} in this trace are not shown — the
          waterfall renders at most {waterfall.rows.length} rows.
        </p>
      )}
    </section>
  );
}
