"use client";

export function Progress({
  value,
  expected,
  barClass = "bg-mint-500",
  label,
}: {
  value: number;
  expected?: number;
  barClass?: string;
  label: string;
}) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v}
      className="relative h-2 w-full rounded-full bg-line"
    >
      <div className={`h-full rounded-full ${barClass}`} style={{ width: `${v}%` }} />
      {expected !== undefined && expected > 0 && expected < 100 && (
        <span
          className="absolute -top-1 h-4 w-0.5 rounded-full bg-ink"
          style={{ left: `calc(${expected}% - 1px)` }}
          title={`Expected by today: ${expected}%`}
          aria-hidden="true"
        />
      )}
    </div>
  );
}
