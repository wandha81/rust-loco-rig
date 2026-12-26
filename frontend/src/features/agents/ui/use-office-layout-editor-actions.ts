"use client";

import type { PointerEvent as ReactPointerEvent } from "react";
import {
  DEFAULT_SCREEN_HREF, DEFAULT_WALLS, EDITABLE_ROOMS, MAX_SLOTS_PER_ROOM, OFFICE_DECORATION_TYPES, OFFICE_OBJECT_TYPES,
  WALL_KINDS, doorOffsetLimit, isOfficeObjectHref, isSlotRoom, isWorkstationRoom, normalizeWalls, objectScreenHref,
  roomWorkstationLabel, slotCoordinatesAtWorld, slotsFor, workstationRoomKeys,
  type CustomRoomPlacement, type DeskSlot, type EditableRoomKey, type OfficeDecorationPlacement,
  type OfficeDecorationType, type OfficeLayoutConfig, type OfficeObjectPlacement, type OfficeObjectType, type RoomPlacement,
  type WallKind, type WallSide,
} from "@/features/workspace";
import { DECORATION_MARKS, clone, type DragState } from "./office-layout-editor-shared";
import type { OfficeLayoutEditorState } from "./use-office-layout-editor";

export type OfficeLayoutEditorModel = OfficeLayoutEditorState & ReturnType<typeof useOfficeLayoutEditorActions>;

/**
 * OfficeLayoutEditor actions: pointer dragging on the plan, room/
 * object/decoration mutators, workstation slot edits, and saving.
 * Extracted verbatim (slice 4ah) on top of the core editor state.
 */
export function useOfficeLayoutEditorActions(core: OfficeLayoutEditorState) {
  const { agents, busy, drag, freeSlots, getRoom, layout, message, newDecorationType, newType, roomName, router, saved, selectedDecoration, selectedDecorationId, selectedDesk, selectedDeskId, selectedFreeSlot, selectedFreeWorkstation, selectedObject, selectedObjectId, selectedPlacement, selectedRoom, setBusy, setDrag, setLayout, setMessage, setNewDecorationType, setNewType, setSaved, setSelectedDecorationId, setSelectedDeskId, setSelectedFreeSlot, setSelectedObjectId, setSelectedRoom, setSlotBusy, setSlotMessage, slotBusy, svgRef } = core;

  function pointerPoint(event: ReactPointerEvent<SVGSVGElement>) {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, z: 0 };
    return { x: ((event.clientX - rect.left) / rect.width) * 48 - 24, z: ((event.clientY - rect.top) / rect.height) * 34 - 16 };
  }

  function beginDrag(event: ReactPointerEvent<SVGElement>, state: Omit<DragState, "startX" | "startZ">) {
    event.preventDefault();
    event.stopPropagation();
    const point = pointerPoint(event as ReactPointerEvent<SVGSVGElement>);
    svgRef.current?.setPointerCapture(event.pointerId);
    setDrag({ ...state, startX: point.x, startZ: point.z });
  }

  function movePointer(event: ReactPointerEvent<SVGSVGElement>) {
    if (!drag) return;
    const point = pointerPoint(event);
    const dx = point.x - drag.startX;
    const dz = point.z - drag.startZ;
    setLayout((current) => {
      const next = clone(current);
      if (drag.kind === "object") {
        const item = next.objects.find((object) => object.id === drag.id);
        if (!item) return current;
        const room = EDITABLE_ROOMS.includes(item.room as EditableRoomKey) ? next.rooms[item.room as EditableRoomKey] : next.customRooms.find((entry) => entry.id === item.room);
        if (!room) return current;
        item.x = Math.max(-0.48, Math.min(0.48, drag.x + dx / room.width));
        item.z = Math.max(-0.48, Math.min(0.48, drag.z + dz / room.depth));
      } else if (drag.kind === "desk") {
        const prior = next.desks[drag.id] ?? { x: drag.x, z: drag.z, rotation: drag.rotation ?? 0 };
        next.desks[drag.id] = { ...prior, x: Math.max(-26, Math.min(26, drag.x + dx)), z: Math.max(-18, Math.min(22, drag.z + dz)) };
      } else if (drag.kind === "slot") {
        const roomKey = drag.room;
        if (!roomKey || !isWorkstationRoom(next, roomKey)) return current;
        const index = Number(drag.id);
        const slots = slotsFor(next, roomKey);
        if (!slots[index]) return current;
        const [x, z] = slotCoordinatesAtWorld(next, roomKey, drag.x + dx, drag.z + dz);
        const updated = slots.map((slot, slotIndex) => slotIndex === index ? { ...slot, x, z } : slot);
        if (isSlotRoom(roomKey)) next.slots = { ...next.slots, [roomKey]: updated };
        else next.customSlots = { ...next.customSlots, [roomKey]: updated };
      } else if (drag.kind === "decoration") {
        next.decorations = next.decorations.map((item) => item.id === drag.id
          ? { ...item, x: Math.max(-32, Math.min(32, drag.x + dx)), z: Math.max(-24, Math.min(24, drag.z + dz)) }
          : item);
      } else if (drag.kind === "door") {
        const custom = next.customRooms.find((entry) => entry.id === drag.id);
        const room = custom ?? next.rooms[drag.id as EditableRoomKey];
        const alongEastWest = custom && (custom.doorSide === "east" || custom.doorSide === "west");
        const sideLength = alongEastWest ? room.depth : room.width;
        const limit = doorOffsetLimit(sideLength);
        const delta = alongEastWest ? (drag.z + dz - room.z) : (drag.x + dx - room.x);
        room.doorOffset = Math.max(-limit, Math.min(limit, delta / sideLength));
      } else {
        const custom = next.customRooms.find((entry) => entry.id === drag.id);
        const room = custom ?? next.rooms[drag.id as EditableRoomKey];
        if (drag.kind === "room") {
          room.x = drag.x + dx;
          room.z = drag.z + dz;
        } else {
          room.width = Math.max(5, Math.min(28, (drag.width ?? room.width) + dx));
          room.depth = Math.max(5, Math.min(24, (drag.depth ?? room.depth) + dz));
          room.x = drag.x + dx / 2;
          room.z = drag.z + dz / 2;
        }
      }
      return next;
    });
  }

  function endDrag(event: ReactPointerEvent<SVGSVGElement>) {
    if (svgRef.current?.hasPointerCapture(event.pointerId)) svgRef.current.releasePointerCapture(event.pointerId);
    setDrag(null);
  }

  function setRoomField(key: EditableRoomKey, field: "x" | "z" | "width" | "depth" | "doorOffset", value: string) {
    const number = Number(value);
    if (!Number.isFinite(number)) return;
    setLayout((current) => ({ ...current, rooms: { ...current.rooms, [key]: { ...current.rooms[key], [field]: number } } }));
  }

  function updateFreeSlot(patch: Partial<DeskSlot>) {
    if (!selectedFreeSlot) return;
    setLayout((current) => {
      const slots = slotsFor(current, selectedFreeSlot.room);
      if (!slots[selectedFreeSlot.index]) return current;
      const updated = slots.map((slot, index) => index === selectedFreeSlot.index ? { ...slot, ...patch } : slot);
      return isSlotRoom(selectedFreeSlot.room)
        ? { ...current, slots: { ...current.slots, [selectedFreeSlot.room]: updated } }
        : { ...current, customSlots: { ...current.customSlots, [selectedFreeSlot.room]: updated } };
    });
  }

  function updateDecoration(patch: Partial<OfficeDecorationPlacement>) {
    if (!selectedDecorationId) return;
    setLayout((current) => ({
      ...current,
      decorations: current.decorations.map((item) =>
        item.id === selectedDecorationId ? { ...item, ...patch } : item),
    }));
  }

  function addDecoration(type: OfficeDecorationType) {
    if (layout.decorations.length >= 200) return;
    const item: OfficeDecorationPlacement = {
      id: typeof crypto !== "undefined" && "randomUUID" in crypto ? `decoration-${crypto.randomUUID()}` : `decoration-${Date.now()}`,
      type,
      x: selectedPlacement?.x ?? 0,
      z: selectedPlacement?.z ?? 0,
      rotation: 0,
      scale: 1,
    };
    setLayout((current) => ({ ...current, decorations: [...current.decorations, item] }));
    setSelectedDecorationId(item.id);
    setSelectedObjectId(null);
    setSelectedDeskId(null);
    setSelectedFreeSlot(null);
  }

  function removeDecoration() {
    if (!selectedDecorationId) return;
    setLayout((current) => ({ ...current, decorations: current.decorations.filter((item) => item.id !== selectedDecorationId) }));
    setSelectedDecorationId(null);
  }

  function addRoom() {
    if (layout.customRooms.length >= 20) return;
    const slots = [-21, -15, -9, -3, 3, 9, 15, 21];
    const x = slots.find((candidateX) => {
      const overlapsFixed = EDITABLE_ROOMS.some((key) => {
        const fixed = layout.rooms[key];
        return Math.abs(candidateX - fixed.x) < (5 + fixed.width) / 2 && Math.abs(14 - fixed.z) < (5 + fixed.depth) / 2;
      });
      const overlapsCustom = layout.customRooms.some((room) => Math.abs(candidateX - room.x) < (5 + room.width) / 2 && Math.abs(14 - room.z) < (5 + room.depth) / 2);
      return !overlapsFixed && !overlapsCustom;
    });
    if (x === undefined) {
      setMessage("There is no free room space in the current layout. Move or remove a room first.");
      return;
    }
    const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? `custom-${crypto.randomUUID()}` : `custom-${Date.now()}`;
    const room: CustomRoomPlacement = { id, name: `New room ${layout.customRooms.length + 1}`, x, z: 14, width: 5, depth: 5, doorOffset: 0, doorSide: "north" };
    setLayout((current) => ({ ...current, customRooms: [...current.customRooms, room] }));
    setMessage("");
    setSelectedRoom(id);
    setSelectedObjectId(null);
    setSelectedDeskId(null);
    setSelectedFreeSlot(null);
    setSelectedDecorationId(null);
  }
  function removeRoom() {
    const selected = layout.customRooms.find((room) => room.id === selectedRoom);
    if (!selected) return;
    const seatedAgents = agents.filter((agent) => agent.room === selected.id && agent.tier !== "concierge");
    if (seatedAgents.length) {
      setMessage(`Move ${seatedAgents.map((agent) => agent.name).join(", ")} to another room before removing ${selected.name}.`);
      return;
    }
    setLayout((current) => {
      const customSlots = { ...current.customSlots };
      delete customSlots[selected.id];
      return { ...current, customRooms: current.customRooms.filter((room) => room.id !== selected.id), objects: current.objects.filter((object) => object.room !== selected.id), customSlots };
    });
    setSelectedRoom("ceo");
    setSelectedFreeSlot(null);
    setSelectedDecorationId(null);
  }
  function updateSelectedRoom(patch: Partial<CustomRoomPlacement>) {
    if (EDITABLE_ROOMS.includes(selectedRoom as EditableRoomKey)) return;
    setLayout((current) => ({ ...current, customRooms: current.customRooms.map((room) => room.id === selectedRoom ? { ...room, ...patch } : room) }));
  }

  const selectedSlotRoom = isWorkstationRoom(layout, selectedRoom) ? selectedRoom : null;
  const selectedSlotCount = selectedSlotRoom ? slotsFor(layout, selectedSlotRoom).length : 0;
  const selectedSeated = selectedSlotRoom ? agents.filter((agent) => agent.room === selectedSlotRoom && agent.tier !== "concierge").length : 0;

  /** Walls of the selected room (fixed rooms keep their wall set in `wallKinds`). */
  const selectedWalls = EDITABLE_ROOMS.includes(selectedRoom as EditableRoomKey)
    ? normalizeWalls(layout.wallKinds?.[selectedRoom as EditableRoomKey])
    : normalizeWalls(layout.customRooms.find((room) => room.id === selectedRoom)?.walls);

  function setWall(side: WallSide, kind: WallKind) {
    if (EDITABLE_ROOMS.includes(selectedRoom as EditableRoomKey)) {
      const key = selectedRoom as EditableRoomKey;
      const next = { ...normalizeWalls(layout.wallKinds?.[key]), [side]: kind };
      setLayout((current) => ({ ...current, wallKinds: { ...current.wallKinds, [key]: next } }));
      return;
    }
    updateSelectedRoom({ walls: { ...selectedWalls, [side]: kind } });
  }

  function applyWallToAll(kind: WallKind) {
    if (EDITABLE_ROOMS.includes(selectedRoom as EditableRoomKey)) {
      const key = selectedRoom as EditableRoomKey;
      setLayout((current) => ({ ...current, wallKinds: { ...current.wallKinds, [key]: { ...DEFAULT_WALLS, north: kind, south: kind, east: kind, west: kind } } }));
      return;
    }
    updateSelectedRoom({ walls: { north: kind, south: kind, east: kind, west: kind } });
  }

  function addObject() {
    const item: OfficeObjectPlacement = {
      id: typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `object-${Date.now()}`,
      room: selectedRoom,
      type: newType,
      x: 0,
      z: 0,
      rotation: 0,
      // A dashboard screen opens a page when its screen is clicked in the 3D office.
      ...(newType === "large_tv" ? { href: DEFAULT_SCREEN_HREF } : {}),
    };
    setLayout((current) => ({ ...current, objects: [...current.objects, item] }));
    setSelectedObjectId(item.id);
    setSelectedDecorationId(null);
    setSelectedFreeSlot(null);
    setSelectedDeskId(null);
  }

  /** Writes the page a selected dashboard screen opens; the value is checked against the allowlist. */
  function setScreenHref(href: string) {
    if (!selectedObjectId || !isOfficeObjectHref(href)) return;
    setLayout((current) => ({
      ...current,
      objects: current.objects.map((item) => (item.id === selectedObjectId ? { ...item, href } : item)),
    }));
  }

  function removeObject() {
    if (!selectedObjectId) return;
    setLayout((current) => ({ ...current, objects: current.objects.filter((item) => item.id !== selectedObjectId) }));
    setSelectedObjectId(null);
  }

  /**
   * Adds or removes one workstation and saves it immediately. The server decides where the desk
   * goes and whether the removal is allowed, and returns the saved plan so the preview follows.
   */
  return {
    addDecoration, addObject, addRoom, applyWallToAll, beginDrag, endDrag,
    movePointer, pointerPoint, removeDecoration, removeObject, removeRoom,
    setRoomField, setScreenHref, setWall, updateDecoration,
    selectedSeated, selectedSlotCount, selectedSlotRoom, selectedWalls, updateFreeSlot, updateSelectedRoom,
  };
}
