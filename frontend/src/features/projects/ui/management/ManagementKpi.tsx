"use client";


/**
 One portfolio KPI tile.
 */
export function Kpi({ label, value, hint, tone = "text-ink" }: { label: string; value: string; hint: string; tone?: string }) {
  return (
    <div className="card flex flex-col p-4">
      <p className="text-[12px] font-medium text-ink-2">{label}</p>
      <p className={`mt-1.5 font-display text-[clamp(1.5rem,3vw,2rem)] leading-none font-bold tracking-tight tabular-nums ${tone}`}>{value}</p>
      <p className="mt-auto pt-2 text-[11px] leading-snug text-ink-3">{hint}</p>
    </div>
  );
}
