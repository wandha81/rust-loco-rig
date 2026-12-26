"use client";

import {
  EDITABLE_ROOMS, ROOM_LABELS, isWorkstationRoom, normalizeWalls, roomWorkstationLabel, slotWorldPoint,
} from "@/features/workspace";
import { DECORATION_LABELS, DECORATION_MARKS, OBJECT_LABELS, OBJECT_MARKS, WallNotes } from "./office-layout-editor-shared";
import type { OfficeLayoutEditorModel } from "./use-office-layout-editor-actions";

export function LayoutEditorCanvas({ panel }: { panel: OfficeLayoutEditorModel }) {
  const { beginDrag, deskMarkers, endDrag, freeSlots, getRoom, layout, movePointer, selectedDecorationId, selectedDeskId, selectedFreeSlot, selectedObjectId, selectedRoom, setSelectedDecorationId, setSelectedDeskId, setSelectedFreeSlot, setSelectedObjectId, setSelectedRoom, svgRef } = panel;
  return (
      <div className="min-w-0">
        <svg
          ref={svgRef}
          viewBox="-24 -16 48 34"
          preserveAspectRatio="none"
          className="h-[310px] w-full touch-none rounded-2xl border border-line bg-paper sm:h-[390px]"
          role="application"
          aria-label="Editable top-down office plan. Drag rooms and objects; drag the square room handle to resize."
          onPointerMove={movePointer}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <defs>
            <pattern id="plan-grid" width="1" height="1" patternUnits="userSpaceOnUse">
              <path d="M 1 0 L 0 0 0 1" fill="none" stroke="#d5e3db" strokeWidth="0.025" />
            </pattern>
          </defs>
          <rect x={-24} y={-16} width={48} height={34} fill="url(#plan-grid)" />
          <path d="M -22 -3.5 H 22" stroke="#b6c8be" strokeWidth="0.18" strokeDasharray="0.4 0.25" />
          <text x={-22} y={-4} fontSize="0.55" fill="#73887c">MAIN CORRIDOR</text>
          {EDITABLE_ROOMS.map((key) => {
            const room = layout.rooms[key];
            const x = room.x - room.width / 2;
            const z = room.z - room.depth / 2;
            const active = key === selectedRoom && !selectedObjectId && selectedDeskId === null && selectedFreeSlot === null && selectedDecorationId === null;
            const doorOnTop = ["employees", "lobby", "cafeteria", "restaurant"].includes(key);
            const doorX = room.x + room.doorOffset * room.width;
            const doorZ = doorOnTop ? z : z + room.depth;
            const doorGap = Math.min(1.8, room.width * 0.3);
            return (
              <g key={key}>
                <rect
                  x={x} y={z} width={room.width} height={room.depth} rx="0.28"
                  fill={active ? "#cdebdc" : "#f9fcfa"}
                  stroke={active ? "#16845e" : "#8ca99a"}
                  strokeWidth={active ? "0.14" : "0.08"}
                  className="cursor-move"
                  onPointerDown={(event) => {
                    setSelectedRoom(key);
                    setSelectedObjectId(null);
                    setSelectedDeskId(null);
                    setSelectedFreeSlot(null);
                    setSelectedDecorationId(null);
                    beginDrag(event, { kind: "room", id: key, x: room.x, z: room.z });
                  }}
                />
                <text x={room.x} y={room.z - 0.15} textAnchor="middle" fontSize="0.66" fontWeight="700" fill="#17392d" pointerEvents="none">{ROOM_LABELS[key]}</text>
                <text x={room.x} y={room.z + 0.65} textAnchor="middle" fontSize="0.45" fill="#668276" pointerEvents="none">{room.width.toFixed(1)} × {room.depth.toFixed(1)} m</text>
                <WallNotes walls={normalizeWalls(layout.wallKinds?.[key])} x={x} z={z} width={room.width} depth={room.depth} doorOnTop={doorOnTop} />
                <line x1={doorX - doorGap / 2} y1={doorZ} x2={doorX + doorGap / 2} y2={doorZ} stroke="#f9fcfa" strokeWidth="0.22" pointerEvents="none" />
                <circle cx={doorX} cy={doorZ} r="0.26" fill="#8264bd" stroke="white" strokeWidth="0.08" className="cursor-ew-resize" onPointerDown={(event) => {
                  setSelectedRoom(key);
                  setSelectedObjectId(null);
                  setSelectedDeskId(null);
                  setSelectedFreeSlot(null);
                  setSelectedDecorationId(null);
                  beginDrag(event, { kind: "door", id: key, x: doorX, z: doorZ });
                }} />
                {key === "lobby" && 2 >= x && 2 <= x + room.width && <circle cx="2" cy={z + room.depth} r="0.2" fill="#b5a3d4" stroke="white" strokeWidth="0.06" aria-label="Public entrance" />}
                {key === "cafeteria" && 9.5 >= x && 9.5 <= x + room.width && <circle cx="9.5" cy={z + room.depth} r="0.2" fill="#b5a3d4" stroke="white" strokeWidth="0.06" aria-label="Patio exit" />}
                {active && <rect
                  x={x + room.width - 0.42} y={z + room.depth - 0.42} width="0.78" height="0.78" rx="0.14"
                  fill="#16845e" stroke="white" strokeWidth="0.1" className="cursor-nwse-resize"
                  onPointerDown={(event) => beginDrag(event, { kind: "resize", id: key, x: room.x, z: room.z, width: room.width, depth: room.depth })}
                />}
              </g>
            );
          })}
          {layout.customRooms.map((room) => {
            const x = room.x - room.width / 2;
            const z = room.z - room.depth / 2;
            const active = room.id === selectedRoom && !selectedObjectId && selectedDeskId === null && selectedFreeSlot === null && selectedDecorationId === null;
            const horizontal = room.doorSide === "north" || room.doorSide === "south";
            const doorX = horizontal ? room.x + room.doorOffset * room.width : room.doorSide === "west" ? x : x + room.width;
            const doorZ = horizontal ? room.doorSide === "north" ? z : z + room.depth : room.z + room.doorOffset * room.depth;
            return <g key={room.id}>
              <rect x={x} y={z} width={room.width} height={room.depth} rx="0.28" fill={active ? "#d9e9f5" : "#f8fbfd"} stroke={active ? "#327cc2" : "#8098aa"} strokeWidth={active ? "0.14" : "0.08"} className="cursor-move" onPointerDown={(event) => { setSelectedRoom(room.id); setSelectedObjectId(null); setSelectedDeskId(null); setSelectedFreeSlot(null); setSelectedDecorationId(null); beginDrag(event, { kind: "room", id: room.id, x: room.x, z: room.z }); }} />
              <text x={room.x} y={room.z} textAnchor="middle" fontSize="0.66" fontWeight="700" fill="#17392d" pointerEvents="none">{room.name}</text>
              <text x={room.x} y={room.z + 0.65} textAnchor="middle" fontSize="0.45" fill="#668276" pointerEvents="none">{room.width.toFixed(1)} × {room.depth.toFixed(1)} m</text>
              <WallNotes walls={normalizeWalls(room.walls)} x={x} z={z} width={room.width} depth={room.depth} />
              {horizontal ? <line x1={doorX - Math.min(0.9, room.width * 0.15)} y1={doorZ} x2={doorX + Math.min(0.9, room.width * 0.15)} y2={doorZ} stroke="#f8fbfd" strokeWidth="0.22" pointerEvents="none" /> : <line x1={doorX} y1={doorZ - Math.min(0.9, room.depth * 0.15)} x2={doorX} y2={doorZ + Math.min(0.9, room.depth * 0.15)} stroke="#f8fbfd" strokeWidth="0.22" pointerEvents="none" />}
              <circle cx={doorX} cy={doorZ} r="0.26" fill="#8264bd" stroke="white" strokeWidth="0.08" className="cursor-move" onPointerDown={(event) => { setSelectedRoom(room.id); setSelectedObjectId(null); setSelectedDeskId(null); setSelectedFreeSlot(null); setSelectedDecorationId(null); beginDrag(event, { kind: "door", id: room.id, x: doorX, z: doorZ }); }} />
              {active && <rect x={x + room.width - 0.42} y={z + room.depth - 0.42} width="0.78" height="0.78" rx="0.14" fill="#16845e" stroke="white" strokeWidth="0.1" className="cursor-nwse-resize" onPointerDown={(event) => beginDrag(event, { kind: "resize", id: room.id, x: room.x, z: room.z, width: room.width, depth: room.depth })} />}
            </g>;
          })}
          {layout.objects.map((object) => {
            const room = getRoom(object.room);
            if (!room) return null;
            const x = room.x + object.x * room.width;
            const z = room.z + object.z * room.depth;
            const active = selectedObjectId === object.id;
            return (
              <g key={object.id} transform={`translate(${x} ${z})`} className="cursor-move" onPointerDown={(event) => {
                setSelectedRoom(object.room);
                setSelectedObjectId(object.id);
                setSelectedDeskId(null);
                setSelectedFreeSlot(null);
                setSelectedDecorationId(null);
                beginDrag(event, { kind: "object", id: object.id, x: object.x, z: object.z, room: object.room });
              }}>
                <circle r="0.52" fill={active ? "#d7b95f" : "#edc95e"} stroke={active ? "#8b6920" : "#b18a2b"} strokeWidth="0.08" />
                <text y="0.16" textAnchor="middle" fontSize="0.42" fontWeight="800" fill="#312d1f" pointerEvents="none">{OBJECT_MARKS[object.type]}</text>
              </g>
            );
          })}
          {deskMarkers.map((desk) => {
            const active = selectedDeskId === desk.id;
            return <g key={`desk-${desk.id}`} transform={`translate(${desk.x} ${desk.z})`} className="cursor-move" aria-label={`${desk.name} workstation`} onPointerDown={(event) => {
              setSelectedRoom(EDITABLE_ROOMS.find((key) => {
                const r = layout.rooms[key];
                return desk.x >= r.x - r.width / 2 && desk.x <= r.x + r.width / 2 && desk.z >= r.z - r.depth / 2 && desk.z <= r.z + r.depth / 2;
              }) ?? selectedRoom);
              setSelectedDeskId(desk.id);
              setSelectedObjectId(null);
              setSelectedFreeSlot(null);
              setSelectedDecorationId(null);
              beginDrag(event, { kind: "desk", id: String(desk.id), x: desk.x, z: desk.z, rotation: desk.rotation });
            }}>
              <circle r="0.38" fill={active ? "#327cc2" : "#70a9db"} stroke={active ? "#174d7e" : "#ffffff"} strokeWidth="0.1" />
              <text y="0.13" textAnchor="middle" fontSize="0.34" fontWeight="800" fill="white" pointerEvents="none">{desk.name.slice(0, 1).toUpperCase()}</text>
            </g>;
          })}
          {layout.decorations.map((decoration) => {
            const active = selectedDecorationId === decoration.id;
            return (
              <g
                key={decoration.id}
                transform={`translate(${decoration.x} ${decoration.z})`}
                className="cursor-move"
                aria-label={DECORATION_LABELS[decoration.type]}
                onPointerDown={(event) => {
                  setSelectedDecorationId(decoration.id);
                  setSelectedObjectId(null);
                  setSelectedDeskId(null);
                  setSelectedFreeSlot(null);
                  beginDrag(event, { kind: "decoration", id: decoration.id, x: decoration.x, z: decoration.z });
                }}
              >
                <circle r="0.5" fill={active ? "#d9eddf" : "#b9d8c6"} stroke={active ? "#286447" : "#5c9875"} strokeWidth="0.1" />
                <text y="0.14" textAnchor="middle" fontSize="0.34" fontWeight="800" fill="#17392d" pointerEvents="none">{DECORATION_MARKS[decoration.type]}</text>
              </g>
            );
          })}
          {freeSlots.map((slot) => {
            const active = selectedFreeSlot?.room === slot.room && selectedFreeSlot.index === slot.index;
            return (
            <g
              key={`free-${slot.key}`}
              transform={`translate(${slot.x} ${slot.z}) rotate(${slot.rotation})`}
              className="cursor-move"
              aria-label={`Free workstation ${slot.index + 1} · ${roomWorkstationLabel(layout, slot.room)}`}
              onPointerDown={(event) => {
                setSelectedRoom(slot.room);
                setSelectedObjectId(null);
                setSelectedDeskId(null);
                setSelectedFreeSlot({ room: slot.room, index: slot.index });
                setSelectedDecorationId(null);
                beginDrag(event, { kind: "slot", id: String(slot.index), room: slot.room, x: slot.x, z: slot.z });
              }}
            >
              <rect x="-0.24" y="-0.24" width="0.48" height="0.48" rx="0.1" fill={active ? "#dcebf7" : "#ffffff"} stroke={active ? "#327cc2" : "#70a9db"} strokeWidth={active ? "0.13" : "0.09"} strokeDasharray="0.16 0.1" />
            </g>
          );
          })}
        </svg>
        <p className="mt-2 text-[12px] text-ink-3">Room coordinates are metres. Blue dots are bot workstations, hollow squares are free workstations, green markers are scene decorations, purple dots are doors, and gold dots are added furniture. Bots route through door openings instead of crossing room walls.</p>
      </div>
  );
}
