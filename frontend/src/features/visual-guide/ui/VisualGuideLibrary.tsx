"use client";

import { Layers, Save } from "lucide-react";
import { GUIDE_DIAGRAMS } from "@/features/visual-guide/ui/diagrams";
import type { VisualGuideViewModel } from "./use-visual-guide-view";

/**
 The diagram library aside: repository charts and saved diagrams.
 */
export function VisualGuideLibrary({ panel }: { panel: VisualGuideViewModel }) {
  const { title, caption, selectedLibraryKey, savedId, savedDiagrams, loadLibraryChart, loadSavedDiagram } = panel;
  return (
    <aside className="space-y-4" aria-label="Diagram library">
      <section className="card p-3 sm:p-4">
        <div className="flex items-center gap-2">
          <Layers size={15} className="text-mint-700" aria-hidden="true" />
          <h2 className="font-display text-[15px] font-bold">Repository library</h2>
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-ink-3">
          Authored in <code className="font-mono">src/components/visual-guide/diagrams.ts</code>.
        </p>
        <ul className="mt-2 max-h-[420px] space-y-1 overflow-y-auto pr-1">
          {GUIDE_DIAGRAMS.map((chart) => {
            const selected = selectedLibraryKey === chart.key;
            return (
              <li key={chart.key}>
                <button
                  type="button"
                  aria-pressed={selected}
                  className={`w-full rounded-xl border px-2.5 py-2 text-left transition-colors ${
                    selected
                      ? "border-plum-500 bg-plum-100 text-plum-800 shadow-sm ring-1 ring-plum-500/40"
                      : "border-line bg-paper/60 text-ink-2 hover:border-mint-300 hover:bg-mint-50 hover:text-ink"
                  }`}
                  onClick={() => loadLibraryChart(chart.key)}
                >
                  <span className="block text-[12px] font-semibold">{chart.title}</span>
                  <span className={`mt-0.5 line-clamp-2 block text-[10px] leading-snug ${selected ? "text-plum-800/75" : "text-ink-3"}`}>
                    {chart.caption}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="card p-3 sm:p-4" aria-label="Saved diagrams">
        <div className="flex items-center gap-2">
          <Save size={15} className="text-plum-800" aria-hidden="true" />
          <h2 className="font-display text-[15px] font-bold">Saved diagrams</h2>
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-ink-3">
          Edit any chart, then <strong className="font-semibold text-ink">Save diagram</strong>. Saved copies live in
          the workspace database.
        </p>
        {savedDiagrams.length ? (
          <ul className="mt-2 max-h-[260px] space-y-1 overflow-y-auto pr-1">
            {savedDiagrams.map((diagram) => {
              const active = savedId === diagram.id;
              return (
                <li key={diagram.id}>
                  <button
                    type="button"
                    aria-pressed={active}
                    className={`w-full rounded-xl border px-2.5 py-2 text-left transition-colors ${
                      active
                        ? "border-plum-500 bg-plum-100 text-plum-800 shadow-sm ring-1 ring-plum-500/40"
                        : "border-line bg-paper/60 text-ink-2 hover:border-plum-500/50 hover:bg-plum-100/40 hover:text-ink"
                    }`}
                    onClick={() => loadSavedDiagram(diagram)}
                  >
                    <span className="block truncate text-[12px] font-semibold">{diagram.title}</span>
                    <span className={`mt-0.5 block text-[10px] ${active ? "text-plum-800/75" : "text-ink-3"}`}>
                      Updated {diagram.updatedAt.slice(0, 10)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-2 rounded-xl border border-dashed border-line-2 px-2.5 py-3 text-[11px] text-ink-3">
            No saved diagrams yet.
          </p>
        )}
      </section>
    </aside>
  );
}
