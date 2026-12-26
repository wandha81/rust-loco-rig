"use client";

import {
  formatMoney, formatMoneyCompact, formatSignedPct,
  type FinanceProjectLineDTO, type TrendForecast, type YearOverYearMonth,
} from "@/features/finance";

/**
 * Presentational leaves and date helpers for the finance console:
 * forecast figures, KPI tiles, and variance cells. Extracted verbatim
 * from FinanceConsole (slice 4ad).
 */
export interface ProjectOption {
  id: number;
  code: string;
  name: string;
}

export const today = () => new Date().toISOString().slice(0, 10);

/** `2026-11` → `Nov 2026`. UTC so SSR and hydration agree on the label. */
export const monthLabel = (month: string) =>
  new Date(`${month}-02T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

/** Every forecast figure carries this tag — it is never a recorded amount. */
export function ForecastTag() {
  return (
    <span className="ml-1 inline-flex translate-y-[-1px] items-center rounded-full border border-lake-300 bg-lake-50 px-1.5 py-0.5 align-middle text-[9px] font-bold uppercase tracking-wider text-lake-800">
      Forecast
    </span>
  );
}

export function Confidence({ value, label }: { value: number; label: "thin" | "fair" | "good" }) {
  const tone = label === "good" ? "text-mint-800" : label === "fair" ? "text-lake-800" : "text-clay-800";
  return (
    <span className={`font-mono text-[10px] font-semibold whitespace-nowrap tabular-nums ${tone}`} title="0–100, drops with thin or volatile history">
      {value}% · {label}
    </span>
  );
}

/** The only shape a forecast money figure is ever shown in. */
export function ForecastRange({ lowMinor, highMinor, compact = false }: { lowMinor: number; highMinor: number; compact?: boolean }) {
  const format = compact ? formatMoneyCompact : formatMoney;
  return (
    <span className="whitespace-nowrap font-mono tabular-nums">
      {format(lowMinor)} – {format(highMinor)}
    </span>
  );
}


/** One figure, shared by the tile and per-project tables. */
export function ForecastCell({ trend }: { trend: TrendForecast }) {
  if (trend.kind !== "projected" || !trend.points[0]) {
    return <span className="text-[10px] leading-snug text-clay-800" title={trend.reason}>insufficient record</span>;
  }
  return (
    <>
      <ForecastRange lowMinor={trend.points[0].lowMinor} highMinor={trend.points[0].highMinor} compact />
      <span className="mt-0.5 block"><Confidence value={trend.confidence} label={trend.confidenceLabel} /></span>
    </>
  );
}

export function YoYDelta({ month }: { month: YearOverYearMonth }) {
  if (month.currentKind === "actual") {
    return month.yoyPct === null ? (
      <span className="text-ink-3">—</span>
    ) : (
      <span className="font-mono tabular-nums">{formatSignedPct(month.yoyPct)}</span>
    );
  }
  if (month.yoyRange) {
    return (
      <span className="whitespace-nowrap font-mono tabular-nums">
        {formatSignedPct(month.yoyRange[0])} … {formatSignedPct(month.yoyRange[1])}
      </span>
    );
  }
  return <span className="text-[11px] text-clay-800">insufficient record</span>;
}

export function Kpi({ label, value, hint, tone = "text-ink" }: { label: string; value: string; hint: string; tone?: string }) {
  return (
    <div className="card flex flex-col p-4">
      <p className="text-[12px] font-medium text-ink-2">{label}</p>
      <p className={`mt-1 font-display text-2xl leading-none font-bold tabular-nums ${tone}`}>{value}</p>
      <p className="mt-auto pt-2 text-[11px] leading-snug text-ink-3">{hint}</p>
    </div>
  );
}

export function Variance({ line }: { line: FinanceProjectLineDTO }) {
  if (!line.hasBudget) return <span className="text-[11px] text-ink-3">No budget</span>;
  const over = line.varianceMinor < 0;
  return (
    <span className={`font-mono text-[12px] font-semibold tabular-nums ${over ? "text-clay-800" : "text-mint-800"}`}>
      {over ? "" : "+"}
      {formatMoney(line.varianceMinor)}
    </span>
  );
}
