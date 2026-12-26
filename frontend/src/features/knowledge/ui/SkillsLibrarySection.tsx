"use client";

import { BookMarked, FileText, Pencil, Trash2, Users } from "lucide-react";
import { Chip } from "@/components/ui";
import { MAX_SKILL_FILE_BYTES } from "../domain/skill";
import { SkillForm } from "./SkillForm";
import type { SkillsConsoleModel } from "./use-skills-console";

/**
 The skill library: search/category filters and the skill cards with carriers and edit forms.
 */
export function SkillsLibrarySection({ panel }: { panel: SkillsConsoleModel }) {
  const { query, setQuery, category, setCategory, editingId, setEditingId, editDraft, setEditDraft, busy, fields, skills, categories, carriers, visible, startEdit, submitEdit, remove } = panel;
  return (
    <>
    <div className="mt-5 flex flex-wrap items-center gap-2">
      <input
        className="field min-h-9 w-full sm:w-64"
        placeholder="Search name, category or definition"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-label="Search skills"
      />
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          className={`rounded-full border px-2.5 py-1 text-[12px] font-medium ${category === "all" ? "border-ink bg-ink text-on-ink" : "border-line-2 bg-surface text-ink-2 hover:text-ink"}`}
          aria-pressed={category === "all"}
          onClick={() => setCategory("all")}
        >
          All
        </button>
        {categories.map((entry) => (
          <button
            key={entry}
            type="button"
            className={`rounded-full border px-2.5 py-1 text-[12px] font-medium ${category === entry ? "border-ink bg-ink text-on-ink" : "border-line-2 bg-surface text-ink-2 hover:text-ink"}`}
            aria-pressed={category === entry}
            onClick={() => setCategory(entry)}
          >
            {entry}
          </button>
        ))}
      </div>
    </div>

    <section aria-label="Skill library" className="mt-3 grid gap-3 sm:grid-cols-2">
      {visible.map((skill) => {
        const people = carriers.get(skill.id) ?? [];
        const editing = editingId === skill.id;
        return (
          <article key={skill.id} className="card p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="truncate font-display text-[15px] font-bold">{skill.name}</h3>
                <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-3">
                  <Chip tone="neutral">{skill.category}</Chip>
                  {skill.skillFilePath && (
                    <span title={`Playbook stored as ${skill.skillFilePath} under the managed skills root`}>
                      <Chip tone="mint">
                        <FileText size={11} aria-hidden="true" /> SKILL.md
                      </Chip>
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1">
                    <Users size={11} aria-hidden="true" /> {skill.agentCount} {skill.agentCount === 1 ? "bot" : "bots"}
                  </span>
                </p>
              </div>
              <div className="flex shrink-0 gap-1">
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => (editing ? setEditingId(null) : startEdit(skill))}
                  aria-expanded={editing}
                  aria-label={`Edit ${skill.name}`}
                >
                  <Pencil size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => void remove(skill)}
                  aria-label={`Remove ${skill.name}`}
                  disabled={busy}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </div>
            </div>

            {editing ? (
              <div className="mt-3 border-t border-line pt-3">
                <SkillForm
                  idPrefix={`skill-${skill.id}`}
                  draft={editDraft}
                  setDraft={setEditDraft}
                  onSubmit={() => void submitEdit(skill.id)}
                  onCancel={() => setEditingId(null)}
                  busy={busy}
                  fields={fields}
                  submitLabel="Save definition"
                  fileHint={
                    skill.skillFilePath
                      ? `Replaces the stored playbook (${skill.skillFilePath}). The file's frontmatter name must match this skill's AgentSkills name.`
                      : `Attach a SKILL.md as this skill's playbook (max ${MAX_SKILL_FILE_BYTES.toLocaleString()} bytes) with valid AgentSkills frontmatter.`
                  }
                />
              </div>
            ) : (
              <>
                <p className="mt-2 text-[12px] leading-relaxed text-ink-2">
                  {skill.definition.trim() || (
                    <span className="text-ink-3">
                      No definition yet. A bot carrying this skill uses the name only — write how it should apply it.
                    </span>
                  )}
                </p>
                {(skill.license || skill.compatibility || skill.allowedTools) && (
                  <p className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-ink-3">
                    {skill.license && <Chip tone="neutral">License: {skill.license}</Chip>}
                    {skill.compatibility && <Chip tone="neutral">Compat: {skill.compatibility}</Chip>}
                    {skill.allowedTools && (
                      <span title="Advisory only — bundled tool hints never widen a bot's tool surface.">
                        <Chip tone="neutral">Tools (advisory): {skill.allowedTools}</Chip>
                      </span>
                    )}
                  </p>
                )}
                <p className="mt-2 flex items-start gap-1.5 border-t border-line pt-2 text-[11px] leading-snug text-ink-3">
                  <BookMarked size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                  {people.length ? people.map((agent) => agent.name).join(", ") : "Not assigned to any bot yet."}
                </p>
              </>
            )}
          </article>
        );
      })}
      {visible.length === 0 && (
        <p className="card p-4 text-[13px] text-ink-3">No skill matches that search. Clear the filter or add the skill above.</p>
      )}
    </section>
    </>
  );
}
