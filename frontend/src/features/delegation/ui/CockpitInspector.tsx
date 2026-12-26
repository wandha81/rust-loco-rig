"use client";

import { Activity, FileText, ScrollText } from "lucide-react";
import { JsonBlock } from "./cockpit-json";
import { CockpitStateTab, CockpitTracesTab, CockpitVfsTab } from "./CockpitTabs";
import type { DelegationCockpitModel } from "./use-delegation-cockpit";

export function CockpitInspector({ panel }: { panel: DelegationCockpitModel }) {
  const { selection, setSelection, tab, setTab } = panel;
  return (
    <>
      {/* Right panel — inspector tabs */}
      <div className="flex min-w-0 flex-col gap-3">
        <div className="card p-3">
          <p className="text-[11px] font-semibold text-ink-2">
            {selection ? `Inspector · ${selection.label}` : "Inspector"}
          </p>
          {selection ? (
            <div className="mt-2">
              <JsonBlock value={selection.payload} />
              <button type="button" className="btn btn-ghost btn-sm mt-1.5" onClick={() => setSelection(null)}>
                Clear selection
              </button>
            </div>
          ) : (
            <p className="mt-1.5 text-[11px] leading-relaxed text-ink-3">
              Click a topology node, a stream event or the HITL card to inspect its recorded state here.
              The tabs below hold the full graph state, the virtual filesystem and the trace tree.
            </p>
          )}
        </div>

        <div role="tablist" aria-label="Cockpit inspector" className="flex flex-wrap gap-1.5">
          {([
            ["state", "State & Checkpoints", Activity],
            ["vfs", "Virtual FS & Artifacts", FileText],
            ["traces", "Trace Tree", ScrollText],
          ] as const).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 text-[10px] font-semibold transition-colors ${
                tab === key ? "border-ink bg-ink text-on-ink" : "border-line-2 bg-surface text-ink-2 hover:border-ink-3 hover:text-ink"
              }`}
            >
              <Icon size={11} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>

        <div className="card min-h-0 flex-1 p-3">
            {tab === "state" ? <CockpitStateTab panel={panel} /> : null}
            {tab === "vfs" ? <CockpitVfsTab panel={panel} /> : null}
            {tab === "traces" ? <CockpitTracesTab panel={panel} /> : null}
        </div>
      </div>
    </>
  );
}
