"use client";

import { MAX_SMART_ROOM_DISPLAYS, SMART_ROOM_ITEM_TYPES } from "@/features/employee/domain/workstation-preferences";
import { ITEM_LABELS } from "./smart-office-types";
import type { SmartOfficeSceneModel } from "./use-smart-office-actions";

export function SmartOfficeControls({ panel }: { panel: SmartOfficeSceneModel }) {
  const { addTypeRef, adding, beginAdd, displayCount, editorMode, floorplanView, moveIdRef, movingId, preferences, setAdding, setContextMenu, setFailed, setFloorplanView, setMessage, setMovingId, setPlacementType } = panel;
  return (
    <>
    <div className={`absolute ${editorMode ? "left-4 top-16" : "left-4 top-32"} z-20 flex max-w-[calc(100vw-2rem)] flex-col gap-2`}>
      {editorMode ? <div className="inline-flex w-fit rounded-xl border border-white/70 bg-paper/95 p-1 shadow-float backdrop-blur-md" aria-label="Floorplan view">
        {(["2d", "3d"] as const).map((view) => <button key={view} type="button" aria-pressed={floorplanView === view} onClick={() => { setFloorplanView(view); setFailed(false); setContextMenu(null); }} className={`rounded-lg px-3 py-1.5 text-[11px] font-bold uppercase ${floorplanView === view ? "bg-ink text-white" : "text-ink-2 hover:bg-surface-2"}`}>{view}</button>)}
      </div> : null}
      {adding ? <div className="grid max-h-48 grid-cols-2 gap-1 overflow-auto rounded-xl border border-white/70 bg-paper/95 p-2 shadow-float backdrop-blur-md">{SMART_ROOM_ITEM_TYPES.map((type) => { const displayLimitReached = (type === "monitor" || type === "tv") && displayCount >= MAX_SMART_ROOM_DISPLAYS; return <button key={type} type="button" disabled={displayLimitReached} onClick={() => beginAdd(type)} className="rounded-lg px-2 py-1.5 text-left text-[10px] font-semibold text-ink-2 hover:bg-mint-100 disabled:cursor-not-allowed disabled:opacity-40">{ITEM_LABELS[type]}</button>; })}</div> : null}
      {movingId || adding ? <button type="button" onClick={() => { addTypeRef.current = null; moveIdRef.current = null; setPlacementType(null); setMovingId(null); setAdding(false); setMessage(""); }} className="w-fit rounded-lg bg-ink/80 px-2.5 py-1.5 text-[10px] font-semibold text-white">Cancel placement</button> : null}
    </div>

    <div className="pointer-events-none absolute bottom-4 left-4 z-10 rounded-xl border border-white/70 bg-paper/90 px-3 py-2 text-[10px] font-semibold text-ink-2 shadow-float backdrop-blur-md">
      Private room · {preferences.roomSizeMeters} m × {preferences.roomSizeMeters} m · {preferences.fairyCount} fairy avatars
      <span className="ml-2 font-normal text-ink-3">{editorMode && floorplanView === "2d" ? "Drag any item to move · select an item for its inspector" : "Click an item to edit · drag to look · scroll to zoom"}</span>
    </div>
    </>
  );
}
