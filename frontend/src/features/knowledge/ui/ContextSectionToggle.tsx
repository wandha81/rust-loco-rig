"use client";


/**
 One include/exclude toggle chip for shared-context composition.
 */
export function SectionToggle({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label htmlFor={id} className="flex items-start gap-2 rounded-lg border border-line bg-paper px-2.5 py-2">
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 size-4 accent-[var(--color-mint-600)]"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="min-w-0">
        <span className="block text-[12px] font-semibold">{label}</span>
        <span className="block text-[11px] leading-snug text-ink-3">{hint}</span>
      </span>
    </label>
  );
}
