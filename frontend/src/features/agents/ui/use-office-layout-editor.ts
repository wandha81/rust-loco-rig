"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { addWorkstation, removeWorkstation, saveOfficeFloorplan } from "@/features/workspace/server/actions";
import {
  EDITABLE_ROOMS, ROOM_LABELS, ROOMS, isWorkstationRoom, slotCoordinatesAtWorld, slotWorldPoint,
  slotsFor, validateOfficeLayout, workstationRoomKeys,
  type CustomRoomPlacement, type DeskSlot, type EditableRoomKey, type OfficeDecorationPlacement,
  type OfficeDecorationType, type OfficeLayoutConfig, type OfficeObjectType, type RoomPlacement,
} from "@/features/workspace";
import type { AgentRosterDTO } from "../domain/roster-dto";
import { clone, type DeskMarker, type DragState } from "./office-layout-editor-shared";

export interface OfficeLayoutEditorProps {
  initialLayout: OfficeLayoutConfig;
  agents: AgentRosterDTO[];
  /** Lets the floor-plan page mirror unsaved edits into the live 3D preview. */
  onLayoutChange?: (layout: OfficeLayoutConfig) => void;
  /** Called when the layout is modified but not yet saved. */
  onChangeUnsaved?: (unsaved: boolean) => void;
}

export type OfficeLayoutEditorState = ReturnType<typeof useOfficeLayoutEditor>;

/**
 * OfficeLayoutEditor core state: layout/selection/drag state, the
 * unsaved-mirror effect, and derived room/desk/decoration selections.
 * Extracted verbatim (slice 4ah); mutators live in the actions hook.
 */
export function useOfficeLayoutEditor({ initialLayout, agents, onLayoutChange, onChangeUnsaved }: OfficeLayoutEditorProps) {
  const router = useRouter();
  const svgRef = useRef<SVGSVGElement>(null);
  const isInitialLayout = useRef(true);
  const [layout, setLayoutState] = useState(() => clone(initialLayout));
  const [saved, setSaved] = useState(() => JSON.stringify(initialLayout));
  const [selectedRoom, setSelectedRoom] = useState<string>("ceo");
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [selectedDeskId, setSelectedDeskId] = useState<number | null>(null);
  const [selectedFreeSlot, setSelectedFreeSlot] = useState<{ room: string; index: number } | null>(null);
  const [selectedDecorationId, setSelectedDecorationId] = useState<string | null>(null);
  const [newType, setNewType] = useState<OfficeObjectType>("large_tv");
  const [newDecorationType, setNewDecorationType] = useState<OfficeDecorationType>("plant");
  const [drag, setDrag] = useState<DragState | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [slotBusy, setSlotBusy] = useState(false);
  const [slotMessage, setSlotMessage] = useState("");


  const setLayout = (update: OfficeLayoutConfig | ((current: OfficeLayoutConfig) => OfficeLayoutConfig)) => {
    setLayoutState(update);
  };

  useEffect(() => {
    if (isInitialLayout.current) {
      isInitialLayout.current = false;
      return;
    }
    onLayoutChange?.(layout);
  }, [layout, onLayoutChange]);

  const selectedObject = layout.objects.find((item) => item.id === selectedObjectId) ?? null;
  const getRoom = (id: string): RoomPlacement | CustomRoomPlacement | undefined => EDITABLE_ROOMS.includes(id as EditableRoomKey) ? layout.rooms[id as EditableRoomKey] : layout.customRooms.find((room) => room.id === id);
  const roomName = (id: string) => ROOM_LABELS[id as EditableRoomKey] ?? layout.customRooms.find((room) => room.id === id)?.name ?? id;
  const selectedPlacement = getRoom(selectedRoom);
  const deskMarkers = useMemo<DeskMarker[]>(() => agents.flatMap((agent) => {
    // A bot's marker sits on its own saved workstation, which is an index into the room's slot list.
    let baseSlot: { room: string | null; x: number; z: number; rotation: number };
    if (agent.tier === "security") {
      const post = ROOMS.gate.stand[0];
      baseSlot = { room: null, x: post.x, z: post.z, rotation: (post.face * 180 / Math.PI + 360) % 360 };
    } else if (agent.tier === "concierge") {
      const counter = ROOMS.lobby.desks[0];
      baseSlot = { room: null, x: counter.x, z: counter.z, rotation: (counter.face * 180 / Math.PI + 360) % 360 };
    } else {
      const key = isWorkstationRoom(layout, agent.room) ? agent.room : "employees";
      const list = slotsFor(layout, key);
      if (!list.length) return [];
      const slot = list[((agent.deskIndex % list.length) + list.length) % list.length];
      baseSlot = { room: key, x: slot.x, z: slot.z, rotation: slot.rotation };
    }
    const transformed = baseSlot.room
      ? (() => { const [x, z] = slotWorldPoint(layout, baseSlot.room!, baseSlot); return { x, z }; })()
      : { x: baseSlot.x, z: baseSlot.z };
    const override = layout.desks[String(agent.id)];
    return [{
      id: agent.id,
      name: agent.name,
      isStaffWorkstation: agent.tier !== "security" && agent.tier !== "concierge",
      x: override?.x ?? transformed.x,
      z: override?.z ?? transformed.z,
      rotation: override?.rotation ?? baseSlot.rotation,
    }];
  }), [agents, layout]);

  /** Workstations with no bot seated at them, drawn as small squares on the plan. */
  const freeSlots = useMemo(() => workstationRoomKeys(layout).flatMap((key) => {
    const list = slotsFor(layout, key);
    const taken = new Set(agents.filter((agent) => agent.room === key && agent.tier !== "concierge").map((agent) => agent.deskIndex));
    return list.flatMap((slot, index) => {
      if (taken.has(index)) return [];
      const [x, z] = slotWorldPoint(layout, key, slot);
      return [{
        key: `${key}-${index}`,
        room: key,
        index,
        rotation: slot.rotation,
        x,
        z,
      }];
    });
  }), [agents, layout]);
  const selectedDesk = deskMarkers.find((desk) => desk.id === selectedDeskId) ?? null;
  const selectedDecoration = layout.decorations.find((item) => item.id === selectedDecorationId) ?? null;
  const selectedFreeWorkstation = selectedFreeSlot
    ? freeSlots.find((slot) => slot.room === selectedFreeSlot.room && slot.index === selectedFreeSlot.index) ?? null
    : null;
  const validation = useMemo(() => validateOfficeLayout(layout), [layout]);
  const dirty = JSON.stringify(layout) !== saved;

  async function changeWorkstations(kind: "add" | "remove") {
    if (slotBusy || dirty || validation) return;
    setSlotBusy(true);
    setSlotMessage("");
    try {
      const result = kind === "add" ? await addWorkstation(selectedRoom) : await removeWorkstation(selectedRoom);
      if (!result.ok) setSlotMessage(result.error);
      else {
        setLayout(result.data.layout);
        setSaved(JSON.stringify(result.data.layout));
        if (kind === "remove" && selectedFreeSlot?.room === selectedRoom && selectedFreeSlot.index >= result.data.count) {
          setSelectedFreeSlot(null);
        }
        setSlotMessage(kind === "add"
          ? `Workstation added to ${roomName(selectedRoom)}. It now has ${result.data.count}.`
          : `Last workstation removed from ${roomName(selectedRoom)}. It now has ${result.data.count}.`);
        router.refresh();
      }
    } catch {
      setSlotMessage("The workstation change could not be saved. Check your connection and try again.");
    } finally {
      setSlotBusy(false);
    }
  }

  async function save() {
    if (busy || !dirty || validation) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await saveOfficeFloorplan(layout);
      if (!result.ok) setMessage(result.error);
      else {
        setSaved(JSON.stringify(layout));
        setMessage("Office floor plan saved to the database.");
        // //TODO::
        // let update:OfficeLayoutConfig | ((current: OfficeLayoutConfig) => OfficeLayoutConfig);
        // const next = typeof update === "function" ? update(current) : update;
      //onLayoutChange?.(next);

        router.refresh();
      }
    } catch {
      setMessage("The office floor plan could not be saved. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return {
    agents, busy, changeWorkstations, deskMarkers, dirty, drag, freeSlots, getRoom,
    initialLayout, isInitialLayout, layout, message, newDecorationType, newType, onChangeUnsaved,
    onLayoutChange, roomName, router, saved, selectedDecoration, selectedDecorationId,
    selectedDesk, selectedDeskId, selectedFreeSlot, selectedFreeWorkstation, selectedObject,
    save, selectedObjectId, selectedPlacement, selectedRoom, setBusy,
    setDrag, setLayout, setLayoutState, setMessage, setNewDecorationType, setNewType,
    setSaved, setSelectedDecorationId, setSelectedDeskId, setSelectedFreeSlot,
    setSelectedObjectId, setSelectedRoom, setSlotBusy, setSlotMessage, slotBusy, slotMessage,
    svgRef, validation,
  };
}
