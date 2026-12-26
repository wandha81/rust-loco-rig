"use client";

import { Plus, X } from "lucide-react";
import { emptyDraft } from "./skills-helpers";
import { SkillForm } from "./SkillForm";
import type { SkillsConsoleModel } from "./use-skills-console";

/**
 The create-skill section with its collapsible form.
 */
export function SkillsCreateSection({ panel }: { panel: SkillsConsoleModel }) {
  const { creating, setCreating, createDraft, setCreateDraft, busy, fields, setFields, submitCreate } = panel;
  return (
  <section className="card mt-5 p-4 sm:p-5" aria-labelledby="skill-create">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 id="skill-create" className="font-display text-lg font-bold">
          New skill
        </h2>
        <p className="text-[12px] text-ink-2">Add a specialism the CEO can assign from the bot editor.</p>
      </div>
      <button type="button" className="btn btn-outline" onClick={() => setCreating((value) => !value)} aria-expanded={creating}>
        {creating ? <X size={15} aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}
        {creating ? "Close" : "Add skill"}
      </button>
    </div>
    {creating && (
      <div className="mt-3 border-t border-line pt-3">
        <SkillForm idPrefix="skill-new" draft={createDraft} setDraft={setCreateDraft} onSubmit={() => void submitCreate()} onCancel={() => { setCreating(false); setCreateDraft(emptyDraft); setFields({}); }} busy={busy} fields={fields} submitLabel="Create skill" />
      </div>
    )}
  </section>
  );
}
