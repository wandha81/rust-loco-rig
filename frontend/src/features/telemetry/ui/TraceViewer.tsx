"use client";
import { useMemo, useState } from "react";
import { openTelemetrySpanAdapter, type StoredSpanLike, type ViewSpan } from "@/features/telemetry/domain/span-adapter";

/**
 * AgentPrism-compatible TraceViewer (ADR-0030 D6, copied-in implementation): renders
 * the stored OTLP spans as a tree with per-span latency/token/cost. Attributes shown
 * are the D8-sanitized bag from `otel_spans` — prompt/response content can never be
 * present here because the store's writer drops it.
 */

function SpanRow({ span, selected, onSelect }: { span: ViewSpan; selected: string | null; onSelect: (span: ViewSpan) => void }) {
  const [open, setOpen] = useState(true);
  const tokens = span.inputTokens !== null || span.outputTokens !== null
    ? `${span.inputTokens ?? "—"} in · ${span.outputTokens ?? "—"} out`
    : null;
  const cost = span.costMinor !== null ? `${span.costMinor} (minor)` : span.costUsd !== null ? `$${span.costUsd.toFixed(6)}` : null;
  return (
    <li>
      <div className={`flex flex-wrap items-baseline gap-x-2 rounded-lg border px-2 py-1.5 text-left ${selected === span.spanId ? "border-mint-300 bg-paper" : "border-line bg-paper/60"}`} style={{ marginLeft: span.depth * 14 }}>
        {span.children.length > 0 && (
          <button type="button" aria-label={open ? "Collapse span" : "Expand span"} className="font-mono text-[10px] text-ink-3" onClick={() => setOpen((v) => !v)}>
            {open ? "▾" : "▸"}
          </button>
        )}
        <button type="button" className="flex flex-wrap items-baseline gap-x-2 text-left" onClick={() => onSelect(span)}>
          <span className="font-mono text-[10px] font-semibold text-ink">{span.name}</span>
          {span.model && <span className="text-[10px] text-ink-3">{span.model}</span>}
          {span.phase && <span className="font-mono text-[9px] text-ink-3">{span.phase}</span>}
          <span className={`font-mono text-[9px] ${span.status === "error" ? "text-clay-800" : "text-ink-3"}`}>{span.status}</span>
          <span className="ml-auto font-mono text-[9px] text-ink-2">{span.durationMs} ms</span>
          {tokens && <span className="font-mono text-[9px] text-ink-3">{tokens}</span>}
          {cost && <span className="font-mono text-[9px] text-ink-3">cost {cost}</span>}
        </button>
      </div>
      {open && span.children.length > 0 && (
        <ul className="mt-1 space-y-1">
          {span.children.map((child) => <SpanRow key={child.spanId} span={child} selected={selected} onSelect={onSelect} />)}
        </ul>
      )}
    </li>
  );
}

export function TraceViewer({ spans, costByPhase }: { spans: readonly StoredSpanLike[]; costByPhase?: Array<{ phase: string; spans: number; costMinor: number; costUsd: number }> }) {
  const [selected, setSelected] = useState<ViewSpan | null>(null);
  const tree = useMemo(() => openTelemetrySpanAdapter.convertStoredSpansToTree(spans), [spans]);
  if (!spans.length) {
    return (
      <p className="mt-2 rounded-lg border border-dashed border-line-2 px-3 py-3 text-[11px] leading-relaxed text-ink-2">
        No OTel spans are correlated with this run yet. Enable <code>RIMORA_OTEL_ENABLED=true</code> and spans
        emitted by the Model Gateway will appear here as a tree.
      </p>
    );
  }
  return (
    <div className="mt-2 space-y-2">
      <p className="text-[10px] font-semibold text-ink">OTel spans (AgentPrism TraceViewer)</p>
      {costByPhase && costByPhase.length > 0 && (
        <p className="font-mono text-[9px] text-ink-3">Cost by phase: {costByPhase.map((row) => `${row.phase}: ${row.spans} spans, ${row.costMinor} minor${row.costUsd ? `, $${row.costUsd.toFixed(6)}` : ""}`).join(" · ")}</p>
      )}
      <ul className="space-y-1">
        {tree.map((span) => <SpanRow key={span.spanId} span={span} selected={selected?.spanId ?? null} onSelect={setSelected} />)}
      </ul>
      {selected && (
        <div className="rounded-xl border border-line bg-paper/60 px-2.5 py-2">
          <p className="text-[10px] font-semibold text-ink">Span attributes (sanitized)</p>
          <dl className="mt-1 space-y-0.5 font-mono text-[9px] text-ink-2">
            {Object.entries(selected.attributes).slice(0, 24).map(([key, value]) => (
              <div key={key} className="flex gap-2"><dt className="shrink-0 text-ink-3">{key}</dt><dd className="break-all">{Array.isArray(value) ? value.join(", ") : String(value)}</dd></div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}
