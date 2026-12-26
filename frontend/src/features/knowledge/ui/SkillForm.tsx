"use client";

import { Check, X } from "lucide-react";
import { MAX_SKILL_CATEGORY, MAX_SKILL_DEFINITION, MAX_SKILL_FILE_BYTES, MAX_SKILL_NAME } from "../domain/skill";
import { type Draft } from "./skills-helpers";

/**
 * The create/edit skill form: name, category, definition, and the
 * optional SKILL.md upload. Extracted verbatim (slice 4ar).
 */
export function SkillForm({
  draft,
  setDraft,
  onSubmit,
  onCancel,
  busy,
  fields,
  submitLabel,
  idPrefix,
  fileHint,
}: {
  draft: Draft;
  setDraft: (draft: Draft) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  busy: boolean;
  fields: Record<string, string>;
  submitLabel: string;
  idPrefix: string;
  fileHint?: string;
}) {
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${idPrefix}-name`} className="label">
            Skill name
          </label>
          <input
            id={`${idPrefix}-name`}
            className="field"
            maxLength={MAX_SKILL_NAME}
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            aria-invalid={Boolean(fields.name)}
            aria-describedby={fields.name ? `${idPrefix}-name-err` : undefined}
            placeholder="Contract review"
          />
          {fields.name && (
            <p id={`${idPrefix}-name-err`} className="error-text">
              {fields.name}
            </p>
          )}
        </div>
        <div>
          <label htmlFor={`${idPrefix}-category`} className="label">
            Category
          </label>
          <input
            id={`${idPrefix}-category`}
            className="field"
            maxLength={MAX_SKILL_CATEGORY}
            value={draft.category}
            onChange={(event) => setDraft({ ...draft, category: event.target.value })}
            placeholder="Legal"
          />
        </div>
      </div>
      <div>
        <label htmlFor={`${idPrefix}-definition`} className="label">
          Definition <span className="font-normal text-ink-3">· what the bot does with it</span>
        </label>
        <textarea
          id={`${idPrefix}-definition`}
          className="field min-h-24"
          maxLength={MAX_SKILL_DEFINITION}
          value={draft.definition}
          onChange={(event) => setDraft({ ...draft, definition: event.target.value })}
          aria-invalid={Boolean(fields.definition)}
          aria-describedby={fields.definition ? `${idPrefix}-definition-err` : `${idPrefix}-definition-hint`}
          placeholder="Read the clause against the template, flag anything that shifts liability, and quote the clause number in the finding."
        />
        {fields.definition ? (
          <p id={`${idPrefix}-definition-err`} className="error-text">
            {fields.definition}
          </p>
        ) : (
          <p id={`${idPrefix}-definition-hint`} className="mt-1 text-[11px] text-ink-3">
            {draft.definition.length}/{MAX_SKILL_DEFINITION} characters. The definition is sent with every prompt that
            mentions this skill.
          </p>
        )}
      </div>
      <div>
        <label htmlFor={`${idPrefix}-file`} className="label">
          SKILL.md <span className="font-normal text-ink-3">· optional AgentSkills file</span>
        </label>
        <input
          id={`${idPrefix}-file`}
          type="file"
          accept=".md,text/markdown,text/plain"
          className="field"
          aria-invalid={Boolean(fields.skillFile)}
          aria-describedby={fields.skillFile ? `${idPrefix}-file-err` : `${idPrefix}-file-hint`}
          onChange={(event) => setDraft({ ...draft, file: event.target.files?.[0] ?? null })}
        />
        {fields.skillFile ? (
          <p id={`${idPrefix}-file-err`} className="error-text">
            {fields.skillFile}
          </p>
        ) : (
          <p id={`${idPrefix}-file-hint`} className="mt-1 text-[11px] text-ink-3">
            {draft.file
              ? `${draft.file.name} · ${draft.file.size.toLocaleString()} bytes — the server checks the frontmatter (name + description) before saving.`
              : (fileHint ?? `Uploading stores the file as this skill's playbook (max ${MAX_SKILL_FILE_BYTES.toLocaleString()} bytes) with valid AgentSkills frontmatter.`)}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          <Check size={15} aria-hidden="true" />
          {busy ? "Saving…" : submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            <X size={15} aria-hidden="true" />
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
