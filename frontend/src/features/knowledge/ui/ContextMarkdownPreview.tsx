"use client";

import { FileText } from "lucide-react";

/**
 The rendered-markdown preview pane with copy support.
 */
export function MarkdownPreview({ markdown, label }: { markdown: string; label: string }) {
  return (
    <div className="rounded-xl border border-line bg-paper">
      <div className="flex items-center justify-between gap-2 border-b border-line px-2.5 py-1.5">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold">
          <FileText size={12} aria-hidden="true" /> {label}
        </p>
        <span className="font-mono text-[10px] text-ink-3">{markdown.length.toLocaleString()} chars</span>
      </div>
      <pre className="max-h-72 overflow-auto px-2.5 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-ink-2">
        {markdown.trim() || "Nothing to show yet."}
      </pre>
    </div>
  );
}

/**
 * Context management, in two halves:
 *  - the one shared Markdown context every bot receives, composed from the CEO's preamble
 *    plus the live sections that are switched on;
 *  - the rank-scoped Markdown documents, where a document's audience is the most junior
 *    rank allowed to read it (senior ranks inherit everything below them).
 */
