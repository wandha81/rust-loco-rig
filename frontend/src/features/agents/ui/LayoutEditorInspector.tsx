"use client";

import {
  DEFAULT_SCREEN_HREF, EDITABLE_ROOMS, MAX_SLOTS_PER_ROOM, OFFICE_DECORATION_TYPES, OFFICE_OBJECT_HREF_LABELS,
  OFFICE_OBJECT_HREFS, OFFICE_OBJECT_TYPES, ROOM_LABELS, WALL_KIND_LABELS, WALL_KINDS, WALL_SIDES, doorOffsetLimit, objectScreenHref,
  isSlotRoom, normalizeWalls, roomWorkstationLabel, slotCoordinatesAtWorld, slotsFor, workstationRoomKeys,
} from "@/features/workspace";
import { DECORATION_LABELS, OBJECT_LABELS, WorkstationComponentsList } from "./office-layout-editor-shared";
import type { CustomRoomPlacement, EditableRoomKey, OfficeDecorationType, OfficeObjectHref, OfficeObjectType, WallKind } from "@/features/workspace";
import type { OfficeLayoutEditorModel } from "./use-office-layout-editor-actions";

export function LayoutEditorInspector({ panel }: { panel: OfficeLayoutEditorModel }) {
  const { addObject, agents, applyWallToAll, changeWorkstations, dirty, layout, message, removeDecoration, removeObject, removeRoom, roomName, selectedDecoration, selectedDesk, selectedFreeSlot, selectedFreeWorkstation, selectedObject, selectedPlacement, selectedRoom, newType, selectedSeated, selectedSlotCount, selectedSlotRoom, selectedWalls, setLayout, setNewType, setRoomField, setScreenHref, setSelectedDecorationId, setSelectedDeskId, setSelectedFreeSlot, setSelectedObjectId, setSelectedRoom, setWall, slotBusy, slotMessage, updateDecoration, updateFreeSlot, updateSelectedRoom, validation } = panel;
  return (
      <div className="space-y-4">
        {selectedDecoration ? (
          <div className="rounded-2xl border border-line bg-paper p-4">
            <h3 className="text-sm font-bold">{DECORATION_LABELS[selectedDecoration.type]}</h3>
            <p className="mt-1 text-[12px] text-ink-3">Scene decoration · drag its marker to move it. Save the floor plan to persist the change.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {([["x", "Position X"], ["z", "Position Z"]] as const).map(([field, label]) => (
                <label key={field} className="text-[11px] font-medium text-ink-3">
                  {label} (m)
                  <input type="number" step="0.25" className="field mt-1 py-2 font-mono" value={selectedDecoration[field]} onChange={(event) => {
                    const value = Number(event.target.value);
                    if (Number.isFinite(value)) updateDecoration({ [field]: value });
                  }} />
                </label>
              ))}
            </div>
            <label className="label mt-4">Rotation · {Math.round(selectedDecoration.rotation)}°</label>
            <input type="range" min="-360" max="360" step="15" className="w-full accent-[#327cc2]" value={selectedDecoration.rotation} onChange={(event) => updateDecoration({ rotation: Number(event.target.value) })} />
            <label className="label mt-4">Size · {selectedDecoration.scale.toFixed(2)}×</label>
            <input type="range" min="0.35" max="3" step="0.05" className="w-full accent-[#327cc2]" value={selectedDecoration.scale} onChange={(event) => updateDecoration({ scale: Number(event.target.value) })} />
            <button type="button" className="btn btn-outline mt-4 w-full text-clay-800" onClick={removeDecoration}>Delete decoration</button>
          </div>
        ) : selectedFreeWorkstation ? (
          <div className="rounded-2xl border border-line bg-paper p-4">
            <h3 className="text-sm font-bold">
              Workstation {selectedFreeWorkstation.index + 1} · {roomWorkstationLabel(layout, selectedFreeWorkstation.room)}
            </h3>
            <p className="mt-1 text-[12px] text-ink-3">
              This workstation belongs to {roomWorkstationLabel(layout, selectedFreeWorkstation.room)}. Drag its hollow marker or edit its position below, then save the floor plan.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {([["x", "Position X"], ["z", "Position Z"]] as const).map(([field, label]) => {
                const slot = slotsFor(layout, selectedFreeWorkstation.room)[selectedFreeWorkstation.index];
                const customRoom = isSlotRoom(selectedFreeWorkstation.room)
                  ? undefined
                  : layout.customRooms.find((room) => room.id === selectedFreeWorkstation.room);
                const dimension = field === "x" ? customRoom?.width : customRoom?.depth;
                return (
                  <label key={field} className="text-[11px] font-medium text-ink-3">
                    {label} (m)
                    <input
                      type="number"
                      step="0.25"
                      className="field mt-1 py-2 font-mono"
                      value={dimension ? slot[field] * dimension : slot[field]}
                      onChange={(event) => {
                        const value = Number(event.target.value);
                        if (Number.isFinite(value)) updateFreeSlot({ [field]: dimension ? value / dimension : value });
                      }}
                    />
                  </label>
                );
              })}
            </div>
            <label className="label mt-4">Facing · {Math.round(selectedFreeWorkstation.rotation)}°</label>
            <input
              type="range"
              min="-360"
              max="360"
              step="15"
              className="w-full accent-[#327cc2]"
              value={selectedFreeWorkstation.rotation}
              onChange={(event) => updateFreeSlot({ rotation: Number(event.target.value) })}
            />
            <WorkstationComponentsList />
            <p className="mt-2 text-[11px] text-ink-3">Workstation positions are saved with the room in the office layout.</p>
          </div>
        ) : selectedDesk ? (
          <div className="rounded-2xl border border-line bg-paper p-4">
            <h3 className="text-sm font-bold">{selectedDesk.name} · {selectedDesk.isStaffWorkstation ? "workstation" : "post"}</h3>
            <p className="mt-1 text-[12px] text-ink-3">Drag the blue marker to move this bot’s desk position. Bot routing will use the saved location.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {([ ["x", "Position X"], ["z", "Position Z"] ] as const).map(([field, label]) => (
                <label key={field} className="text-[11px] font-medium text-ink-3">{label}<input type="number" step="0.25" className="field mt-1 py-2 font-mono" value={selectedDesk[field]} onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isFinite(value)) setLayout((current) => ({ ...current, desks: { ...current.desks, [String(selectedDesk.id)]: { ...selectedDesk, [field]: value } } }));
                }} /></label>
              ))}
            </div>
            <label className="label mt-4">Facing · {Math.round(selectedDesk.rotation)}°</label>
            <input type="range" min="0" max="360" step="15" className="w-full accent-[#327cc2]" value={selectedDesk.rotation} onChange={(event) => setLayout((current) => ({ ...current, desks: { ...current.desks, [String(selectedDesk.id)]: { ...selectedDesk, rotation: Number(event.target.value) } } }))} />
            {selectedDesk.isStaffWorkstation && <WorkstationComponentsList />}
            <button type="button" className="btn btn-outline mt-3 w-full" onClick={() => setLayout((current) => { const desks = { ...current.desks }; delete desks[String(selectedDesk.id)]; return { ...current, desks }; })}>Reset to default position</button>
          </div>
        ) : !selectedObject ? (
          <div className="rounded-2xl border border-line bg-paper p-4">
            <h3 className="text-sm font-bold">{roomName(selectedRoom)}</h3>
            <p className="mt-1 text-[12px] text-ink-3">Move by dragging the room. Resize from its lower-right handle.</p>
            {selectedSlotRoom && (
              <fieldset className="mt-4 rounded-xl border border-line p-3">
                <legend className="px-1 text-[11px] font-semibold text-ink-3">{roomWorkstationLabel(layout, selectedSlotRoom)} workstations</legend>
                <p className="text-[12px] leading-relaxed text-ink-2">
                  <strong>{selectedSlotCount}</strong> of {MAX_SLOTS_PER_ROOM} workstations · {selectedSeated}{" "}
                  {selectedSeated === 1 ? "bot seated" : "bots seated"} · capacity {selectedSlotCount}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => void changeWorkstations("add")}
                    disabled={slotBusy || dirty || selectedSlotCount >= MAX_SLOTS_PER_ROOM}
                  >
                    Add workstation
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost text-clay-800"
                    onClick={() => void changeWorkstations("remove")}
                    disabled={slotBusy || dirty || selectedSlotCount === 0}
                    title={selectedSeated > 0 ? "A workstation with a bot in it cannot be removed." : undefined}
                  >
                    Remove last workstation
                  </button>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
                  One workstation is one seat, so this number is the room&apos;s capacity. Changes save straight away and
                  the desk appears or disappears in the 3D office at its slot; bots walk to it through the doorway. A
                  seated bot is never deleted — a workstation with a bot in it is refused, naming the bot.
                </p>
                <WorkstationComponentsList />
                {dirty && <p className="mt-1 text-[11px] text-clay-800">Save the floor plan first: adding or removing a workstation writes the saved layout.</p>}
                {slotMessage && <p role="status" className="mt-2 text-[12px] leading-relaxed text-ink-2">{slotMessage}</p>}
              </fieldset>
            )}
            {!EDITABLE_ROOMS.includes(selectedRoom as EditableRoomKey) && selectedPlacement && "doorSide" in selectedPlacement && <>
              <label className="label mt-3">Room name<input className="field mt-1" maxLength={48} value={selectedPlacement.name} onChange={(event) => updateSelectedRoom({ name: event.target.value })} /></label>
              <label className="label mt-2">Door wall<select className="field mt-1" value={selectedPlacement.doorSide} onChange={(event) => updateSelectedRoom({ doorSide: event.target.value as CustomRoomPlacement["doorSide"] })}><option value="north">North</option><option value="south">South</option><option value="east">East</option><option value="west">West</option></select></label>
              <button type="button" className="btn btn-sm btn-ghost mt-2 text-clay-800" onClick={removeRoom}><span aria-hidden="true">×</span> Remove room</button>
            </>}
            <fieldset className="mt-4 rounded-xl border border-line p-3">
              <legend className="px-1 text-[11px] font-semibold text-ink-3">Walls</legend>
              <div className="space-y-1.5">
                {WALL_SIDES.map((side) => (
                  <div key={side} className="flex items-center gap-2">
                    <span className="w-12 shrink-0 text-[11px] font-medium capitalize text-ink-3">{side}</span>
                    <select
                      aria-label={`${side} wall finish`}
                      className="field flex-1 py-1.5 text-[12px]"
                      value={selectedWalls[side]}
                      onChange={(event) => setWall(side, event.target.value as WallKind)}
                    >
                      {WALL_KINDS.map((kind) => <option key={kind} value={kind}>{WALL_KIND_LABELS[kind]}</option>)}
                    </select>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button type="button" className="btn btn-sm btn-outline" onClick={() => applyWallToAll("window")}>All windows</button>
                <button type="button" className="btn btn-sm btn-outline" onClick={() => applyWallToAll("glass")}>All glass</button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => applyWallToAll("solid")}>All solid</button>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-ink-3">Glass and window walls stay walk-through-proof: bots still use the doorway.</p>
            </fieldset>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {([ ["x", "Center X"], ["z", "Center Z"], ["width", "Width"], ["depth", "Depth"] ] as const).map(([field, label]) => (
                <label key={field} className="text-[11px] font-medium text-ink-3">{label} (m)<input type="number" step="0.5" className="field mt-1 py-2 font-mono" value={selectedPlacement?.[field] ?? 0} onChange={(event) => EDITABLE_ROOMS.includes(selectedRoom as EditableRoomKey) ? setRoomField(selectedRoom as EditableRoomKey, field, event.target.value) : updateSelectedRoom({ [field]: Number(event.target.value) })} /></label>
              ))}
            </div>
            <label className="label mt-4">Door position · {Math.round((selectedPlacement?.doorOffset ?? 0) * 100)}% from center</label>
            <input type="range" min={-doorOffsetLimit(selectedPlacement && "doorSide" in selectedPlacement && (selectedPlacement.doorSide === "east" || selectedPlacement.doorSide === "west") ? selectedPlacement.depth : selectedPlacement?.width ?? 8)} max={doorOffsetLimit(selectedPlacement && "doorSide" in selectedPlacement && (selectedPlacement.doorSide === "east" || selectedPlacement.doorSide === "west") ? selectedPlacement.depth : selectedPlacement?.width ?? 8)} step="0.01" className="w-full accent-[#8264bd]" value={selectedPlacement?.doorOffset ?? 0} onChange={(event) => EDITABLE_ROOMS.includes(selectedRoom as EditableRoomKey) ? setRoomField(selectedRoom as EditableRoomKey, "doorOffset", event.target.value) : updateSelectedRoom({ doorOffset: Number(event.target.value) })} />
            <div className="mt-4 border-t border-line pt-3">
              <label htmlFor="add-object-type" className="label">Add to this room</label>
              <select id="add-object-type" className="field" value={newType} onChange={(event) => setNewType(event.target.value as OfficeObjectType)}>
                {OFFICE_OBJECT_TYPES.map((type) => <option key={type} value={type}>{OBJECT_LABELS[type]}</option>)}
              </select>
              <button type="button" className="btn btn-outline mt-2 w-full" onClick={addObject} disabled={layout.objects.length >= 100}>Add furniture / equipment</button>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-line bg-paper p-4">
            <h3 className="text-sm font-bold">{OBJECT_LABELS[selectedObject.type]}</h3>
            <p className="mt-1 text-[12px] text-ink-3">In {roomName(selectedObject.room)} · drag the marker to move it.</p>
            <label className="label mt-4">Rotation · {Math.round(selectedObject.rotation)}°</label>
            <input type="range" min="0" max="360" step="15" className="w-full accent-[#16845e]" value={selectedObject.rotation} onChange={(event) => setLayout((current) => ({ ...current, objects: current.objects.map((item) => item.id === selectedObject.id ? { ...item, rotation: Number(event.target.value) } : item) }))} />
            {selectedObject.type === "large_tv" && (
              <>
                <label className="label mt-4" htmlFor="object-href">Opens when its screen is clicked</label>
                <select
                  id="object-href"
                  className="field"
                  value={objectScreenHref(selectedObject)}
                  onChange={(event) => setScreenHref(event.target.value)}
                >
                  {OFFICE_OBJECT_HREFS.map((href: OfficeObjectHref) => (
                    <option key={href} value={href}>{OFFICE_OBJECT_HREF_LABELS[href]}</option>
                  ))}
                </select>
                <p className="mt-1.5 text-[11px] leading-relaxed text-ink-3">
                  Clicking the screen in the 3D office opens this page. The room panel carries the same shortcut as a button.
                </p>
              </>
            )}
            <button type="button" className="btn btn-outline mt-3 w-full text-clay-800" onClick={removeObject}>Remove item</button>
            <div className="mt-4 border-t border-line pt-3">
              <label htmlFor="add-object-type" className="label">Add another item to {roomName(selectedRoom)}</label>
              <select id="add-object-type" className="field" value={newType} onChange={(event) => setNewType(event.target.value as OfficeObjectType)}>
                {OFFICE_OBJECT_TYPES.map((type) => <option key={type} value={type}>{OBJECT_LABELS[type]}</option>)}
              </select>
              <button type="button" className="btn btn-outline mt-2 w-full" onClick={addObject} disabled={layout.objects.length >= 100}>Add furniture / equipment</button>
            </div>
          </div>
        )}
        <div className={`rounded-xl px-3 py-2.5 text-[12px] leading-relaxed ${validation ? "bg-clay-50 text-clay-800" : "bg-mint-50 text-mint-900"}`} role={validation ? "alert" : "status"}>
          {validation ?? (message || (dirty ? "Unsaved layout edits" : "Floor plan is saved"))}
        </div>
      </div>
  );
}
