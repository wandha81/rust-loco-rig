"use client";

import type { CreateProjectFormModel } from "./use-create-project-form";

/**
 The form basics: project name/kind and description fields.
 */
export function CreateProjectBasics({ panel }: { panel: CreateProjectFormModel }) {
  const { busy, fields, form, set } = panel;
  return (
    <>
  <div className="grid gap-3 sm:grid-cols-2">
    <label>
      <span className="mb-1 block text-[12px] font-medium text-ink-2">Project code</span>
      <input
        className="field font-mono uppercase"
        value={form.code}
        maxLength={8}
        placeholder="HEL"
        disabled={busy}
        onChange={(event) => set("code", event.target.value.toUpperCase())}
      />
      {fields.code && <span className="mt-1 block text-[12px] text-clay-800">{fields.code}</span>}
    </label>
    <label>
      <span className="mb-1 block text-[12px] font-medium text-ink-2">Project name</span>
      <input className="field" value={form.name} maxLength={80} disabled={busy} onChange={(event) => set("name", event.target.value)} />
      {fields.name && <span className="mt-1 block text-[12px] text-clay-800">{fields.name}</span>}
    </label>
  </div>
  <label>
    <span className="mb-1 block text-[12px] font-medium text-ink-2">What is it for?</span>
    <textarea
      className="field min-h-20"
      value={form.summary}
      maxLength={400}
      disabled={busy}
      placeholder="One or two sentences on the outcome this project delivers."
      onChange={(event) => set("summary", event.target.value)}
    />
    {fields.summary && <span className="mt-1 block text-[12px] text-clay-800">{fields.summary}</span>}
  </label>
    </>
  );
}
