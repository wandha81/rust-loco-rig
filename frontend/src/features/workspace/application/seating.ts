import type { ActionResult } from "@/shared/result";
import { MAX_SLOTS_PER_ROOM, isSlotRoom, type DeskSlot, type OfficeLayoutConfig } from "../domain/floor-plan";
import { normalizeOfficeLayout, validateOfficeLayout } from "../domain/office-layout";
import { isWorkstationRoom, nextSlotPosition, roomWorkstationLabel, seatableRooms, slotCount, slotsFor } from "../domain/office-slots";

export interface Assignment { agentId: number; room: string }
export interface WorkstationUpdate { layout: OfficeLayoutConfig; count: number }

interface SeatingTransaction {
  activeStaff(): Promise<{ id: number; room: string; deskIndex: number }[]>;
  assign(id: number, room: string, deskIndex: number): Promise<void>;
  saveLayout(value: string): Promise<void>;
}

export interface SeatingRepository {
  prepare(): Promise<void>;
  loadLayout(): Promise<OfficeLayoutConfig>;
  saveLayout(value: string): Promise<void>;
  transaction(write: (tx: SeatingTransaction) => Promise<void>): Promise<void>;
  activeOccupants(room: string): Promise<{ id: number; name: string; deskIndex: number }[]>;
  activeInRooms(rooms: string[]): Promise<{ name: string; room: string }[]>;
}

export const ASSIGNMENT_ERROR = "Choose an office room with workstations for each staff member.";
export const SLOT_ROOM_ERROR = "Workstations can only be added to existing office rooms.";

/** Only known operator-facing refusals may escape the roster transaction as readable text. */
export class ReadableError extends Error {}

function serialize(layout: OfficeLayoutConfig): string {
  const value = JSON.stringify(layout);
  if (value.length > 40_000) throw new ReadableError("The office layout is too large to save.");
  return value;
}

/** The readable refusal when a plan seats more bots in a room than that room has workstations. */
function roomCapacityError(label: string, seated: number, capacity: number): string {
  if (capacity === 0) return `There are no workstations in the ${label}, so no bot can be seated there. Add a workstation on /floorplan first.`;
  return `There ${capacity === 1 ? "is 1 workstation" : `are ${capacity} workstations`} in the ${label}, but this plan seats ${seated} bots there. Add workstations on /floorplan or move a bot to another room.`;
}

export async function updateOfficeLayout(assignments: Assignment[], repo: SeatingRepository): Promise<ActionResult> {
  await repo.prepare();
  const layout = await repo.loadLayout();
  const roomKeys = seatableRooms(layout);
  if (assignments.some(a => !roomKeys.includes(a.room))) return { ok: false, error: ASSIGNMENT_ERROR };
  const capacity = Object.fromEntries(roomKeys.map(room => [room, slotCount(layout, room)]));
  await repo.transaction(async tx => {
    const staff = await tx.activeStaff();
    if (new Set(assignments.map(a => a.agentId)).size !== assignments.length ||
        staff.length !== assignments.length || staff.some(a => !assignments.some(x => x.agentId === a.id))) {
      throw new Error("STAFF_ROSTER_MISMATCH");
    }
    const chosen = new Map(assignments.map(a => [a.agentId, a.room]));
    const counts = Object.fromEntries(roomKeys.map(room => [room, 0]));
    for (const a of staff) counts[chosen.get(a.id)!]++;
    for (const room of roomKeys) {
      if (counts[room] > capacity[room]) throw new ReadableError(roomCapacityError(roomWorkstationLabel(layout, room), counts[room], capacity[room]));
    }

    // Roster order sets the desk index. Only a changed seat invalidates a bot's override.
    const deskAt = Object.fromEntries(roomKeys.map(room => [room, 0]));
    const desks = { ...layout.desks };
    let desksChanged = false;
    for (const a of staff) {
      const room = chosen.get(a.id)!;
      const deskIndex = deskAt[room]++;
      if ((a.room !== room || a.deskIndex !== deskIndex) && desks[String(a.id)]) {
        delete desks[String(a.id)];
        desksChanged = true;
      }
      await tx.assign(a.id, room, deskIndex);
    }
    if (desksChanged) await tx.saveLayout(serialize({ ...layout, desks }));
  });
  return { ok: true, data: null };
}

function withSlots(layout: OfficeLayoutConfig, room: string, slots: DeskSlot[]): OfficeLayoutConfig {
  return isSlotRoom(room)
    ? { ...layout, slots: { ...layout.slots, [room]: slots } }
    : { ...layout, customSlots: { ...layout.customSlots, [room]: slots } };
}

/** Place the next workstation on the room lattice and validate the resulting plan before saving. */
export async function addWorkstation(room: string, repo: SeatingRepository): Promise<ActionResult<WorkstationUpdate>> {
  await repo.prepare();
  const layout = await repo.loadLayout();
  if (!isWorkstationRoom(layout, room)) return { ok: false, error: SLOT_ROOM_ERROR };
  const label = roomWorkstationLabel(layout, room);
  const list = slotsFor(layout, room);
  if (list.length >= MAX_SLOTS_PER_ROOM) {
    return { ok: false, error: `The ${label} cannot hold more than ${MAX_SLOTS_PER_ROOM} workstations. Remove one before adding another.` };
  }
  const slot = nextSlotPosition(layout, room);
  if (!slot) {
    return { ok: false, error: `There is no free floor space left in the ${label} for another workstation. Enlarge the room on the floor plan, or move a desk or screen out of the way.` };
  }
  const next = withSlots(layout, room, [...list, slot]);
  const validation = validateOfficeLayout(next);
  if (validation) return { ok: false, error: validation };
  await repo.saveLayout(serialize(next));
  return { ok: true, data: { layout: next, count: list.length + 1 } };
}

/** Only the last workstation can be removed. Never silently move or strand a bot. */
export async function removeWorkstation(room: string, repo: SeatingRepository): Promise<ActionResult<WorkstationUpdate>> {
  await repo.prepare();
  const layout = await repo.loadLayout();
  if (!isWorkstationRoom(layout, room)) return { ok: false, error: SLOT_ROOM_ERROR };
  const label = roomWorkstationLabel(layout, room);
  const list = slotsFor(layout, room);
  if (!list.length) return { ok: false, error: `There are no workstations in the ${label} to remove.` };
  const index = list.length - 1;
  const seated = await repo.activeOccupants(room);
  const occupant = seated.find(agent => agent.deskIndex === index);
  if (occupant) {
    return {
      ok: false,
      error: `${occupant.name} is seated at workstation ${index + 1} in the ${label}. Move that bot to another room in the seating plan before removing this workstation.`,
    };
  }
  const stranded = seated.find(agent => agent.deskIndex > index);
  if (stranded) {
    return {
      ok: false,
      error: `${stranded.name} holds workstation ${stranded.deskIndex + 1} in the ${label}, which would no longer exist. Move that bot to another room in the seating plan first.`,
    };
  }
  const next = withSlots(layout, room, list.slice(0, index));
  await repo.saveLayout(serialize(next));
  return { ok: true, data: { layout: next, count: index } };
}

export async function saveOfficeFloorplan(input: OfficeLayoutConfig, repo: SeatingRepository): Promise<ActionResult> {
  await repo.prepare();
  const savedLayout = await repo.loadLayout();
  const removedRooms = savedLayout.customRooms.filter(room => !input.customRooms.some(next => next.id === room.id));
  if (removedRooms.length) {
    const [agent] = await repo.activeInRooms(removedRooms.map(room => room.id));
    if (agent) {
      const room = removedRooms.find(entry => entry.id === agent.room);
      return { ok: false, error: `Move ${agent.name} to another room before removing ${room?.name ?? "this room"}.` };
    }
  }
  // Fill missing slots for plans saved before workstations were editable.
  await repo.saveLayout(serialize(normalizeOfficeLayout(input)));
  return { ok: true, data: null };
}
