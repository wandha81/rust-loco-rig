"use client";

import { Check, FileJson, Plus, WorkflowIcon } from "lucide-react";
import { WorkflowEditor } from "./WorkflowEditor";
import type { WorkflowViewModel } from "./use-workflow-view";

/**
 The saved-workflows library list beside the mounted editor (or the empty state).
 */
export function WorkflowViewLibrary({ panel }: { panel: WorkflowViewModel }) {
  const { workflows, draft, selected, grouped, startNew, selectWorkflow, handleSaved } = panel;
  return (
    <>
    <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
      <aside className="card h-fit p-3 sm:p-4" aria-label="Saved workflows">
        <div className="flex items-center gap-2">
          <WorkflowIcon size={15} className="text-mint-700" aria-hidden="true" />
          <h2 className="font-display text-[15px] font-bold">Workflows</h2>
        </div>
        {grouped.length === 0 ? (
          <p className="mt-2 text-[12px] text-ink-3">No workflows yet. Create one or import a JSON file.</p>
        ) : (
          <div className="mt-2 space-y-3">
            {grouped.map(([category, items]) => (
              <div key={category}>
                <p className="eyebrow mb-1">{category}</p>
                <ul className="space-y-1">
                  {items.map((item) => {
                    const active = selected?.id === item.id;
                    return (
                      <li key={`${category}-${item.id}`}>
                        <button
                          type="button"
                          aria-current={active ? "true" : undefined}
                          onClick={() => selectWorkflow(item)}
                          className={`w-full rounded-xl border px-2.5 py-2 text-left transition-colors ${
                            active
                              ? "border-plum-500 bg-plum-100 shadow-sm ring-1 ring-plum-500/40"
                              : "border-line bg-paper/60 hover:border-mint-300 hover:bg-mint-50"
                          }`}
                        >
                          <span className="flex items-start gap-1.5">
                            <span className="min-w-0 flex-1 text-[12px] font-semibold text-ink">{item.name}</span>
                            {item.isTemplate ? (
                              <span className="shrink-0 rounded-full bg-lake-100 px-1.5 py-0.5 text-[9px] font-semibold text-lake-800">Template</span>
                            ) : null}
                          </span>
                          <span className="mt-0.5 line-clamp-2 block text-[10px] leading-snug text-ink-3">
                            {item.description || "No description."}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
        <p className="mt-3 flex items-start gap-1.5 text-[10px] leading-relaxed text-ink-3">
          <FileJson size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
          Exported files keep labels, kinds, edge labels and canvas positions.
        </p>
      </aside>

      <div className="min-w-0">
        {selected ? (
          <WorkflowEditor key={`editor-${selected.id || "draft"}`} workflow={selected} onSaved={handleSaved} />
        ) : (
          <div className="card grid min-h-[420px] place-items-center p-8 text-center">
            <div>
              <WorkflowIcon size={28} className="mx-auto text-mint-700" aria-hidden="true" />
              <h2 className="mt-2 font-display text-xl font-bold">No workflow selected</h2>
              <p className="mx-auto mt-1 max-w-md text-[13px] leading-relaxed text-ink-2">
                Pick a saved diagram on the left or create a new one. Import a JSON export to add it to the database.
              </p>
              <button type="button" className="btn btn-primary btn-sm mt-3" onClick={startNew}>
                <Plus size={15} aria-hidden="true" />
                New workflow
              </button>
            </div>
          </div>
        )}
      </div>
    </div>

    <p className="mt-5 flex items-center gap-1.5 text-[11px] text-ink-3">
      <Check size={13} aria-hidden="true" />
      Workflow records are documentation. They are never read by the meeting worker, SDLC gate or tool orchestrator.
    </p>
    </>
  );
}
