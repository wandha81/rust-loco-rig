"use client";

import { ArrowDownToLine, Check, Copy, Eye, Globe2 } from "lucide-react";
import { NOTES_MAX } from "../domain/context";
import { SectionToggle } from "./ContextSectionToggle";
import { MarkdownPreview } from "./ContextMarkdownPreview";
import type { ContextsConsoleModel } from "./use-contexts-console";

/**
 The shared-context section: composition toggles and the bot-facing preview.
 */
export function ContextsSharedSection({ panel }: { panel: ContextsConsoleModel }) {
  const { notes, setNotes, includeProjects, setIncludeProjects, includeActivity, setIncludeActivity, includeMeetings, setIncludeMeetings, sharedBusy, sharedMessage, showPreview, setShowPreview, projects, preview, hidden, dirty, download, meetings, copy, saveShared } = panel;
  return (
    <>
    {/* Shared context */}
    <section className="card mt-5 p-4 sm:p-5" aria-labelledby="shared-context">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <h2 id="shared-context" className="flex items-center gap-1.5 font-display text-lg font-bold">
            <Globe2 size={16} className="text-mint-700" aria-hidden="true" /> Shared context
          </h2>
          <p className="mt-1 text-[12px] leading-relaxed text-ink-2">
            One Markdown document every bot receives, whatever its rank. Your standing notes come first; the sections
            below are generated from live records at request time, so they can never go stale.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-1.5">
          <button type="button" className="btn btn-sm btn-outline" onClick={() => void copy(preview)}>
            <Copy size={13} aria-hidden="true" /> Copy
          </button>
          <button type="button" className="btn btn-sm btn-outline" onClick={() => download(preview)}>
            <ArrowDownToLine size={13} aria-hidden="true" /> .md
          </button>
          <button type="button" className="btn btn-sm btn-ghost" aria-expanded={showPreview} onClick={() => setShowPreview((value) => !value)}>
            <Eye size={13} aria-hidden="true" /> Preview
          </button>
        </div>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <div>
          <label htmlFor="shared-notes" className="label">
            Standing notes <span className="font-normal text-ink-3">· Markdown</span>
          </label>
          <textarea
            id="shared-notes"
            className="field min-h-64 font-mono text-[12px]"
            maxLength={NOTES_MAX}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder={"## How we work\n\n- Report the truth early.\n- Every action has an owner."}
          />
          <p className="mt-1 text-[11px] text-ink-3">
            {notes.length.toLocaleString()}/{NOTES_MAX.toLocaleString()} characters. Headings, tables and lists are
            passed through unchanged.
          </p>

          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <SectionToggle
              id="shared-projects"
              label="Projects"
              hint="Every live project, its phase, points and lead."
              checked={includeProjects}
              onChange={setIncludeProjects}
            />
            <SectionToggle
              id="shared-activity"
              label="Formal activity"
              hint="The latest 20 board events with who did what."
              checked={includeActivity}
              onChange={setIncludeActivity}
            />
            <SectionToggle
              id="shared-meetings"
              label="Meetings"
              hint="The latest 12 meetings: topic, host and attendees."
              checked={includeMeetings}
              onChange={setIncludeMeetings}
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-primary" onClick={() => void saveShared()} disabled={sharedBusy || !dirty}>
              <Check size={15} aria-hidden="true" />
              {sharedBusy ? "Saving…" : "Save shared context"}
            </button>
            {dirty && <span className="text-[11px] text-ink-3">Unsaved changes</span>}
          </div>
          {sharedMessage && (
            <p
              role={sharedMessage.tone === "error" ? "alert" : "status"}
              className={`mt-2 rounded-lg border px-2.5 py-1.5 text-[12px] ${
                sharedMessage.tone === "error" ? "border-clay-300 bg-clay-100 text-clay-800" : "border-mint-300 bg-mint-50 text-mint-800"
              }`}
            >
              {sharedMessage.text}
            </p>
          )}
        </div>

        {showPreview && <MarkdownPreview markdown={preview} label="Exactly what every bot receives" />}
      </div>
    </section>
    </>
  );
}
