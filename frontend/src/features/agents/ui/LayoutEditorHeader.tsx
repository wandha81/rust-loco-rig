"use client";

import { OFFICE_DECORATION_TYPES } from "@/features/workspace";
import { DECORATION_LABELS } from "./office-layout-editor-shared";
import type { OfficeDecorationType } from "@/features/workspace";
import type { OfficeLayoutEditorModel } from "./use-office-layout-editor-actions";

export function LayoutEditorHeader({ panel }: { panel: OfficeLayoutEditorModel }) {
  const { addDecoration, addRoom, busy, dirty, layout, newDecorationType, save, setNewDecorationType, validation } = panel;
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="floorplan-editor-title" className="font-display text-lg font-bold">3D office floor plan</h2>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ink-2">Drag rooms to reposition them, use the corner handle to resize, drag the purple door marker to move a doorway, and drag blue bot markers to relocate their workstations. Add and arrange scene decorations, then give each wall a window or glass finish. Saved changes update the navigable office and route bots around walls.</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <button type="button" className="btn btn-outline" onClick={addRoom} disabled={layout.customRooms.length >= 20}>
          <span aria-hidden="true">+</span> Add room
        </button>
        <label className="sr-only" htmlFor="add-decoration-type">Decoration type</label>
        <select id="add-decoration-type" className="field max-w-36" value={newDecorationType} onChange={(event) => setNewDecorationType(event.target.value as OfficeDecorationType)}>
          {OFFICE_DECORATION_TYPES.map((type) => <option key={type} value={type}>{DECORATION_LABELS[type]}</option>)}
        </select>
        <button type="button" className="btn btn-outline" onClick={() => addDecoration(newDecorationType)} disabled={layout.decorations.length >= 200}>
          Add decoration
        </button>
        <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={!dirty || busy || Boolean(validation)}>{busy ? "Saving…" : "Save floor plan"}</button>
      </div>
    </div>
  );
}
