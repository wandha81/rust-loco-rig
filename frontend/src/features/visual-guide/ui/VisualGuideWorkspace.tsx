"use client";

import { ClipboardPaste, Download, FileCode2, FolderOpen, Loader2, RotateCcw, Save, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { MermaidDiagram } from "@/features/visual-guide/ui/MermaidDiagram";
import { MAX_SOURCE_BYTES } from "./visual-guide-helpers";
import type { VisualGuideViewModel } from "./use-visual-guide-view";

/**
 The chart workspace: source editor with actions and the live preview.
 */
export function VisualGuideWorkspace({ panel }: { panel: VisualGuideViewModel }) {
  const { source, setSource, rendered, title, setTitle, caption, setCaption, savedId, status, error, saving, fileRef, handleFile, pasteFromClipboard, resetToLibrary, downloadSource, saveDiagram, deleteSavedDiagram } = panel;
  return (
    <div className="min-w-0 space-y-4">
      <section className="card p-3 sm:p-4" aria-label="Chart source">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary btn-sm" onClick={saveDiagram} disabled={saving || !title.trim() || !source.trim()}>
            {saving ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
            {saving ? "Saving…" : savedId ? "Update diagram" : "Save diagram"}
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => fileRef.current?.click()}>
            <FolderOpen size={15} aria-hidden="true" />
            Open file
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={pasteFromClipboard}>
            <ClipboardPaste size={15} aria-hidden="true" />
            Paste from clipboard
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={downloadSource} disabled={!source.trim()}>
            <Download size={15} aria-hidden="true" />
            Download source
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={resetToLibrary}>
            <RotateCcw size={15} aria-hidden="true" />
            Reset
          </button>
          {savedId !== null && (
            <button type="button" className="btn btn-ghost btn-sm text-clay-800" onClick={deleteSavedDiagram} disabled={saving}>
              <Trash2 size={15} aria-hidden="true" />
              Delete saved
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept=".mmd,.mermaid,.md,.markdown,.txt,text/plain,text/markdown"
            className="sr-only"
            aria-label="Open a Mermaid source file"
            onChange={(event) => {
              void handleFile(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-ink-3">
            <ShieldCheck size={13} aria-hidden="true" />
            Strict rendering
          </span>
        </div>

        <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
          On Windows or Linux paste with <kbd className="rounded bg-paper px-1 font-mono">Ctrl+V</kbd>; on macOS use{" "}
          <kbd className="rounded bg-paper px-1 font-mono">⌘V</kbd>. Files may be a bare Mermaid source or a fenced{" "}
          <code className="font-mono">```mermaid</code> block inside Markdown.
        </p>

        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <label className="block">
            <span className="label">Chart title</span>
            <input
              className="field"
              value={title}
              maxLength={120}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Chart title"
            />
          </label>
          <label className="block">
            <span className="label">Caption (optional)</span>
            <input
              className="field"
              value={caption}
              maxLength={400}
              onChange={(event) => setCaption(event.target.value)}
              placeholder="One line describing the chart"
            />
          </label>
        </div>

        <label className="mt-3 block">
          <span className="label flex items-center gap-1.5">
            <FileCode2 size={14} aria-hidden="true" />
            Mermaid source
          </span>
          <textarea
            className="field min-h-[220px] resize-y font-mono text-[12px] leading-relaxed"
            value={source}
            maxLength={MAX_SOURCE_BYTES}
            spellCheck={false}
            onChange={(event) => setSource(event.target.value)}
            aria-describedby="mermaid-source-help"
          />
        </label>
        <p id="mermaid-source-help" className="mt-1 text-[11px] text-ink-3">
          The preview follows your edits after a short pause. Render failures keep the source visible.
        </p>

        {status && <p className="mt-2 rounded-xl bg-mint-50 px-3 py-2 text-[12px] text-mint-800" role="status">{status}</p>}
        {error && <p className="mt-2 rounded-xl bg-clay-50 px-3 py-2 text-[12px] font-medium text-clay-800" role="alert">{error}</p>}
      </section>

      <section aria-label="Chart preview">
        {rendered.trim() ? (
          <MermaidDiagram chart={rendered} title={title || "Mermaid chart"} caption={caption || undefined} />
        ) : (
          <div className="grid min-h-64 place-items-center rounded-2xl border border-dashed border-line-2 bg-surface p-6 text-center">
            <div>
              <Sparkles size={22} className="mx-auto text-mint-700" aria-hidden="true" />
              <p className="mt-2 text-[13px] font-semibold">Open a file or paste a chart to preview it</p>
              <p className="mt-1 text-[12px] text-ink-3">The editor above is the same source the viewer renders.</p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
