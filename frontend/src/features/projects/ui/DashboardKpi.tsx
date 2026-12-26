"use client";

import { type ReactNode } from "react";

/**
 * One portfolio KPI tile with an optional detail line. Extracted
 * verbatim (slice 4as).
 */
export function Kpi({ label, value, children, tone = "text-ink" }: { label: string; value: string; children?: ReactNode; tone?: string }) {
  return (
    <div className="card flex flex-col p-4 sm:p-5">
      <p className="text-[13px] font-medium text-ink-2">{label}</p>
      <p className={`mt-2 font-display text-[clamp(1.75rem,4vw,2.375rem)] leading-none font-bold tracking-tight tabular-nums ${tone}`}>{value}</p>
      <div className="mt-auto pt-3 text-[13px] leading-snug text-ink-2">{children}</div>
    </div>
  );
}
