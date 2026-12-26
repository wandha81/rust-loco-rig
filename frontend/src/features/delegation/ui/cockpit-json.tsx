"use client";

/**
 * Pretty-printed JSON leaf for cockpit inspector panels. Extracted
 * verbatim from DelegationCockpit (slice 4ag).
 */
export function JsonBlock({ value, label }: { value: unknown; label?: string }) {
  return (
    <div className="min-w-0">
      {label ? <p className="mb-1 text-[10px] font-semibold tracking-wide text-ink-3 uppercase">{label}</p> : null}
      <pre className="thin-scroll max-h-64 overflow-auto rounded-lg bg-paper p-3 font-mono text-[11px] leading-5 whitespace-pre-wrap text-ink ring-1 ring-line">
        {JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}
