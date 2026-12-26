"use client";

import { ITEM_LABELS, normalizeFloorRotation } from "./smart-office-types";
import type { SmartOfficeSceneModel } from "./use-smart-office-actions";

export function SmartOfficeInspector({ panel }: { panel: SmartOfficeSceneModel }) {
  const { beginMove, editDisplay, editorMode, floorplanView, inspectorOpen, preferences, removeItem, resetTransform, saveTransform, saving, selectedId, selectedItem, setInspectorOpen, setSelectedId, setTransformDraft, transformDraft } = panel;
  return (
    <>
    {editorMode && inspectorOpen ? <aside className={`absolute right-4 top-4 z-30 max-h-[calc(100dvh-2rem)] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-line bg-paper/95 p-4 shadow-float backdrop-blur-md ${floorplanView === "2d" ? "max-h-[min(50dvh,30rem)]" : ""}`} aria-label="Floorplan item inspector">
      <p className="eyebrow">Private floorplan</p>
      <div className="mt-1 flex items-center justify-between gap-2"><h2 className="font-display text-lg font-bold text-ink">Item inspector</h2><button type="button" onClick={() => setInspectorOpen(false)} className="rounded-md px-2 py-1 text-xs font-semibold text-ink-3 hover:bg-surface-2">Hide</button></div>
      <label className="mt-3 block text-xs font-semibold text-ink-2">Selected item
        <select value={selectedId ?? ""} onChange={(event) => { const id = event.target.value || null; setSelectedId(id); const next = preferences.roomItems.find((item) => item.id === id); setTransformDraft(next ? { ...next } : null); }} className="mt-1 block w-full rounded-lg border border-line bg-surface px-2 py-2 text-sm text-ink">
          <option value="">Choose an item…</option>{preferences.roomItems.map((item) => <option key={item.id} value={item.id}>{ITEM_LABELS[item.type]} · {item.id}</option>)}
        </select>
      </label>
      {selectedItem && transformDraft ? <>
        <div className="mt-3 grid grid-cols-3 gap-2">{(["x", "y", "z"] as const).map((axis) => <label key={axis} className="text-[10px] font-bold uppercase text-ink-3">{axis}
          <input type="number" min={axis === "y" ? 0 : -4} max={axis === "y" ? 3 : 4} step="0.05" value={transformDraft[axis]} onChange={(event) => setTransformDraft({ ...transformDraft, [axis]: Number(event.target.value) })} className="mt-1 w-full rounded-md border border-line bg-surface px-2 py-1.5 text-xs text-ink" />
        </label>)}</div>
        <label className="mt-3 block text-[10px] font-bold uppercase text-ink-3">Facing · {Math.round(((transformDraft.rotationY % 360) + 360) % 360)}°
          <input aria-label={`Rotate ${ITEM_LABELS[selectedItem.type]} around the floor`} type="range" min="0" max="360" step="15" value={((transformDraft.rotationY % 360) + 360) % 360} onChange={(event) => setTransformDraft({ ...transformDraft, rotationY: normalizeFloorRotation(Number(event.target.value)) })} className="mt-1 w-full accent-[#16845e]" />
        </label>
        <p className="mt-3 text-[10px] font-bold uppercase tracking-wide text-ink-3">3D rotation · degrees</p>
        <div className="mt-1 grid grid-cols-3 gap-2">{(["rotationX", "rotationY", "rotationZ"] as const).map((axis) => <label key={axis} className="text-[10px] font-bold uppercase text-ink-3">{axis.slice(-1)}
          <input type="number" min={-180} max={180} step="1" value={transformDraft[axis]} onChange={(event) => setTransformDraft({ ...transformDraft, [axis]: Number(event.target.value) })} className="mt-1 w-full rounded-md border border-line bg-surface px-2 py-1.5 text-xs text-ink" />
        </label>)}</div>
        <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={saving} onClick={() => void saveTransform()} className="rounded-lg bg-ink px-3 py-2 text-[11px] font-bold text-white disabled:opacity-50">Save transform</button><button type="button" disabled={saving} onClick={resetTransform} className="rounded-lg border border-line px-3 py-2 text-[11px] font-semibold text-ink-2">Reset</button></div>
        <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3"><button type="button" disabled={saving} onClick={() => beginMove(selectedItem)} className="rounded-lg border border-line px-3 py-2 text-[11px] font-semibold text-ink-2">Move on floor</button>
          {selectedItem.type === "monitor" || selectedItem.type === "tv" ? <button type="button" onClick={() => editDisplay(selectedItem)} className="rounded-lg border border-line px-3 py-2 text-[11px] font-semibold text-ink-2">Edit its display</button> : null}
          <button type="button" disabled={saving} onClick={() => void removeItem(selectedItem)} className="rounded-lg border border-clay-200 px-3 py-2 text-[11px] font-semibold text-clay-800">Delete</button>
        </div>
      </> : <p className="mt-3 text-xs leading-relaxed text-ink-3">Select an item from the list or click it in the room to change position, elevation, and rotation.</p>}
      <p className="mt-3 text-[10px] leading-relaxed text-ink-3">X/Z position stays inside the room, elevation is 0–3 m, and each rotation is limited to −180°…180°.</p>
    </aside> : null}

    {editorMode && !inspectorOpen ? <button type="button" onClick={() => setInspectorOpen(true)} className="absolute right-4 top-4 z-30 rounded-xl border border-white/70 bg-paper/95 px-3 py-2 text-xs font-bold text-ink shadow-float">Show inspector</button> : null}
    </>
  );
}
