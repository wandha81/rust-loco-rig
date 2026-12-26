"use client";

import { type DirectToolDTO } from "../domain/direct-contract";

/**
 * One direct-tool argument field, rendered by kind (boolean/text/
 * number/json). Extracted verbatim (slice 4aw).
 */
export function ToolField({
  field,
  value,
  onChange,
}: {
  field: DirectToolDTO["fields"][number];
  value: string;
  onChange: (value: string) => void;
}) {
  const id = `tool-arg-${field.name}`;
  const label = (
    <label htmlFor={id} className="label">
      {field.name}
      {field.required && <span className="text-clay-700"> *</span>}
      {field.kind === "number" && <span className="ml-1 font-normal text-ink-3">number</span>}
      {(field.kind === "text" || field.kind === "json") && <span className="ml-1 font-normal text-ink-3">text</span>}
    </label>
  );

  if (field.kind === "boolean") {
    return (
      <div className="flex items-center gap-2.5">
        <input
          id={id}
          type="checkbox"
          checked={value === "true"}
          onChange={(event) => onChange(event.target.checked ? "true" : "")}
          className="size-4 rounded border-line-2"
        />
        <label htmlFor={id} className="text-[13px] font-semibold text-ink">
          {field.name}
        </label>
      </div>
    );
  }

  if (field.kind === "enum") {
    return (
      <div>
        {label}
        <select id={id} className="field" value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="">—</option>
          {(field.values ?? []).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </div>
    );
  }

  return (
    <div>
      {label}
      {field.kind === "text" || field.kind === "json" ? (
        <textarea
          id={id}
          rows={field.kind === "json" ? 5 : 4}
          className="field resize-y font-mono text-[13px]"
          value={value}
          maxLength={field.kind === "json" ? 4_000 : field.maxLength}
          placeholder={field.kind === "json" ? '{ "status": "done" }' : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input
          id={id}
          type={field.kind === "number" ? "number" : "text"}
          inputMode={field.kind === "number" ? "numeric" : undefined}
          className="field"
          value={value}
          maxLength={field.kind === "number" ? undefined : field.maxLength}
          min={field.minimum}
          max={field.maximum}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {field.kind === "json" && (
        <p className="mt-1 text-[12px] leading-relaxed text-ink-3">
          Raw JSON. The tool re-validates it, so a mistake comes back as its own reason.
        </p>
      )}
      {field.description && <p className="mt-1 text-[12px] leading-relaxed text-ink-3">{field.description}</p>}
    </div>
  );
}
