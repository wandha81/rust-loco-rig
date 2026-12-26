"use client";

import { Check, ChevronDown, Lock, Pencil, Plus, Trash2, X } from "lucide-react";
import { Chip } from "@/components/ui";
import { AUDIENCE_RANKS, CONTEXT_BODY_MAX, CONTEXT_TITLE_MAX } from "../domain/context";
import { contextMarkdown } from "../application/contexts";
import { rankLabel, type Rank } from "@/shared/rank";;
import { fmtDay } from "@/features/projects";
import { emptyDraft } from "./contexts-helpers";
import { MarkdownPreview } from "./ContextMarkdownPreview";
import type { ContextsConsoleModel } from "./use-contexts-console";

/**
 The rank-scoped contexts section: viewer switcher, create/edit form, and document cards.
 */
export function ContextsRankSection({ panel }: { panel: ContextsConsoleModel }) {
  const { viewer, setViewer, creating, setCreating, draft, setDraft, editingId, setEditingId, busy, fields, setFields, message, contexts, visible, hidden, startEdit, remove, submitDraft } = panel;
  return (
    <>
    {/* Rank-scoped contexts */}
    <section className="card mt-5 p-4 sm:p-5" aria-labelledby="rank-context">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <h2 id="rank-context" className="flex items-center gap-1.5 font-display text-lg font-bold">
            <Lock size={15} className="text-lake-500" aria-hidden="true" /> Rank-scoped context
          </h2>
          <p className="mt-1 text-[12px] leading-relaxed text-ink-2">
            Choose the most junior rank that may read a document. Everyone above that rank inherits it; everyone below
            never sees a word — in the prompt, on the page, or in a model call.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-outline shrink-0"
          aria-expanded={creating}
          onClick={() => {
            setCreating((value) => !value);
            if (creating) {
              setEditingId(null);
              setDraft(emptyDraft);
              setFields({});
            }
          }}
        >
          {creating ? <X size={15} aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}
          {creating ? "Close editor" : "New context"}
        </button>
      </div>

      {message && (
        <p
          role={message.tone === "error" ? "alert" : "status"}
          className={`mt-3 rounded-lg border px-2.5 py-1.5 text-[12px] ${
            message.tone === "error" ? "border-clay-300 bg-clay-100 text-clay-800" : "border-mint-300 bg-mint-50 text-mint-800"
          }`}
        >
          {message.text}
        </p>
      )}

      {creating && (
        <div className="mt-3 border-t border-line pt-3">
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void submitDraft();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="context-title" className="label">
                  Title
                </label>
                <input
                  id="context-title"
                  className="field"
                  maxLength={CONTEXT_TITLE_MAX}
                  value={draft.title}
                  onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                  aria-invalid={Boolean(fields.title)}
                  aria-describedby={fields.title ? "context-title-err" : undefined}
                  placeholder="Management reporting standard"
                />
                {fields.title && (
                  <p id="context-title-err" className="error-text">
                    {fields.title}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="context-audience" className="label">
                  Audience — most junior rank allowed
                </label>
                <select
                  id="context-audience"
                  className="field"
                  value={draft.audience}
                  onChange={(event) => setDraft({ ...draft, audience: event.target.value as Rank })}
                >
                  {AUDIENCE_RANKS.map((rank) => (
                    <option key={rank} value={rank}>
                      {rankLabel(rank)} and above
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="context-body" className="label">
                Body <span className="font-normal text-ink-3">· Markdown</span>
              </label>
              <textarea
                id="context-body"
                className="field min-h-40 font-mono text-[12px]"
                maxLength={CONTEXT_BODY_MAX}
                value={draft.body}
                onChange={(event) => setDraft({ ...draft, body: event.target.value })}
                aria-invalid={Boolean(fields.body)}
                aria-describedby={fields.body ? "context-body-err" : "context-body-hint"}
                placeholder={"Escalate a delivery risk to the project lead first, then the GM.\n\n| Situation | First contact |\n| --- | --- |"}
              />
              {fields.body ? (
                <p id="context-body-err" className="error-text">
                  {fields.body}
                </p>
              ) : (
                <p id="context-body-hint" className="mt-1 text-[11px] text-ink-3">
                  {draft.body.length.toLocaleString()}/{CONTEXT_BODY_MAX.toLocaleString()} characters.
                </p>
              )}
            </div>
            {fields.audience && (
              <p role="alert" className="error-text">
                {fields.audience}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button type="submit" className="btn btn-primary" disabled={busy}>
                <Check size={15} aria-hidden="true" />
                {busy ? "Saving…" : editingId ? "Save changes" : "Save context"}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setCreating(false);
                  setEditingId(null);
                  setDraft(emptyDraft);
                  setFields({});
                }}
                disabled={busy}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        <span className="text-[11px] font-semibold tracking-wide uppercase text-ink-3">View as</span>
        <div className="flex flex-wrap gap-1.5">
          {AUDIENCE_RANKS.map((rank) => (
            <button
              key={rank}
              type="button"
              aria-pressed={viewer === rank}
              onClick={() => setViewer(rank)}
              className={`rounded-full border px-2.5 py-1 text-[12px] font-medium ${
                viewer === rank ? "border-ink bg-ink text-on-ink" : "border-line-2 bg-surface text-ink-2 hover:text-ink"
              }`}
            >
              {rankLabel(rank)}
            </button>
          ))}
        </div>
        <span className="ml-auto text-[11px] text-ink-3">
          {visible.length} readable · {hidden} hidden from {rankLabel(viewer)}
        </span>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <div>
          <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-ink-2">
            <ChevronDown size={12} aria-hidden="true" /> A {rankLabel(viewer)} bot receives
          </p>
          {visible.length ? (
            <div className="space-y-2">
              {visible.map((context) => (
                <article key={context.id} className="rounded-xl border border-line bg-surface p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-[13px] font-semibold">{context.title}</h3>
                      <p className="text-[10px] text-ink-3">
                        <Chip tone="neutral">{rankLabel(context.audience)} and above</Chip>{" "}
                        <span className="ml-1">
                          {context.authorName} · updated {fmtDay(context.updatedAt.slice(0, 10))}
                        </span>
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        aria-label={`Edit ${context.title}`}
                        onClick={() => startEdit(context)}
                      >
                        <Pencil size={13} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        aria-label={`Delete ${context.title}`}
                        disabled={busy}
                        onClick={() => void remove(context)}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <p className="mt-1.5 line-clamp-3 text-[11px] leading-relaxed whitespace-pre-wrap text-ink-2">{context.body}</p>
                </article>
              ))}
            </div>
          ) : (
            <p className="rounded-xl border border-line bg-paper p-2.5 text-[12px] text-ink-3">
              A {rankLabel(viewer)} bot has no rank-scoped context — only the shared context.
            </p>
          )}
        </div>

        <MarkdownPreview markdown={contextMarkdown(visible)} label={`Markdown a ${rankLabel(viewer)} bot receives`} />
      </div>

      {hidden > 0 && (
        <p className="mt-3 rounded-lg border border-line bg-paper px-2.5 py-1.5 text-[11px] leading-relaxed text-ink-3">
          {hidden} {hidden === 1 ? "document is" : "documents are"} written above {rankLabel(viewer)}. They are never
          included in that rank&apos;s prompt, so a junior bot cannot repeat a C-suite note.
        </p>
      )}
    </section>
    </>
  );
}
