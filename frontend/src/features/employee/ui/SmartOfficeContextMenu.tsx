"use client";

import { ITEM_LABELS } from "./smart-office-types";
import type { SmartOfficeSceneModel } from "./use-smart-office-actions";

export function SmartOfficeContextMenu({ panel }: { panel: SmartOfficeSceneModel }) {
  const { beginMove, contextMenu, editDisplay, editorMode, removeItem, saving, setContextMenu } = panel;
  return (
    <>
    {contextMenu ? <div className="absolute z-30 min-w-40 rounded-xl border border-line bg-paper p-1.5 shadow-float" style={{ left: contextMenu.x, top: contextMenu.y }} role="menu" aria-label={`${ITEM_LABELS[contextMenu.item.type]} actions`}>
      <p className="px-2 py-1.5 text-[10px] font-extrabold uppercase tracking-wide text-ink-3">{ITEM_LABELS[contextMenu.item.type]}</p>
      <button type="button" role="menuitem" onClick={() => beginMove(contextMenu.item)} className="block w-full rounded-lg px-2 py-1.5 text-left text-[11px] font-semibold text-ink hover:bg-mint-100">Move</button>
      {contextMenu.item.type === "monitor" || contextMenu.item.type === "tv" ? <button type="button" role="menuitem" onClick={() => editDisplay(contextMenu.item)} className="block w-full rounded-lg px-2 py-1.5 text-left text-[11px] font-semibold text-ink hover:bg-mint-100">Set screen content…</button> : null}
      <button type="button" role="menuitem" disabled={saving} onClick={() => void removeItem(contextMenu.item)} className="block w-full rounded-lg px-2 py-1.5 text-left text-[11px] font-semibold text-clay-800 hover:bg-clay-100 disabled:opacity-50">Delete</button>
      <button type="button" role="menuitem" onClick={() => setContextMenu(null)} className="block w-full rounded-lg px-2 py-1.5 text-left text-[11px] text-ink-3 hover:bg-surface-2">Close</button>
    </div> : null}
    </>
  );
}
