import {
  defaultOfficeLayout, normalizeOfficeLayout, roomWorkstationLabel, slotCount, slotSeat, workstationRoomKeys,
  type DepartmentDTO, type SlotRoomKey,
} from "@/features/workspace";
import { AVATAR_LOOKS, defaultShirtColorForTier, intToHex } from "@/shared/avatar";
import type { Rank } from "@/shared/rank";
import type { ActionFailure, ActionResult } from "@/shared/result";
import type { AgentPatch, StaffProfile } from "../domain/profile";

interface Occupant { id: number; room: string; deskIndex: number }
interface Roster {
  active: Occupant[];
  names: { name: string }[];
  layout?: string;
}

interface ProfileTransaction {
  model(id: number): Promise<number | null>;
  knownSkills(ids: number[]): Promise<number[]>;
  writeProfile(id: number, input: AgentPatch, modelId: number | null): Promise<void>;
  assignedSkills(id: number): Promise<number[]>;
  replaceSkills(id: number, ids: number[]): Promise<void>;
}

export interface ProfileRepository {
  prepare(): Promise<void>;
  departments(): Promise<DepartmentDTO[]>;
  targets(): Promise<{ id: number; name: string; isRetired: boolean }[]>;
  transaction(edit: (tx: ProfileTransaction) => Promise<void>): Promise<void>;
  roster(): Promise<Roster>;
  insert(row: ReturnType<typeof newStaffRow>): Promise<{ id: number }>;
}

/** Edit does not seed. Inactive targets win over *all* field errors; retired names still count. */
export async function validateProfileEdit(
  id: number, input: AgentPatch, repo: ProfileRepository,
): Promise<ActionFailure | void> {
  const { name, department, title } = input;
  const fields: Record<string, string> = {};
  if (name.length < 2) fields.name = "Use at least 2 characters for a bot name.";
  if (title.length < 2) fields.title = "Give this bot a role title.";
  const departments = await repo.departments();
  if (!departments.some(row => row.name === department)) fields.department = "Choose a department.";
  const others = await repo.targets();
  const target = others.find(other => other.id === id);
  if (!target || target.isRetired) return { ok: false, error: "This bot is no longer on the active roster." };
  if (others.some(other => other.id !== id && other.name.trim().toLowerCase() === name.toLowerCase())) {
    fields.name = "That bot name is already in use.";
  }
  if (input.shiftStartMin < 360 || input.shiftStartMin > 660) {
    fields.shiftStartMin = "Shifts start between 06:00 and 11:00.";
  } else if (input.breakStartMin < input.shiftStartMin + 180 || input.breakStartMin > input.shiftStartMin + 360) {
    fields.breakStartMin = "Start the break 3 to 6 hours into the shift, so it falls mid-day.";
  }
  if (input.overtimeMinutes < 0 || input.overtimeMinutes > 240) fields.overtimeMinutes = "Overtime can be up to 4 hours.";
  if (Object.keys(fields).length) return { ok: false, error: "Check the highlighted fields.", fields };
}

/** Only existing models and skills can be assigned. Editing an unchanged skill set causes no write to it. */
export async function saveProfile(id: number, input: AgentPatch, repo: ProfileRepository): Promise<ActionResult> {
  await repo.transaction(async tx => {
    const modelId = input.modelId === null ? null : await tx.model(input.modelId);
    const valid = input.skillIds.length ? await tx.knownSkills(input.skillIds) : [];
    await tx.writeProfile(id, input, modelId);
    const assigned = await tx.assignedSkills(id);
    if (assigned.length === valid.length && assigned.every(skill => valid.includes(skill))) return;
    await tx.replaceSkills(id, valid);
  });
  return { ok: true, data: null };
}

function findDesk(tier: StaffProfile["tier"], roster: Roster): ActionResult<{ room: string; deskIndex: number }> {
  const preferred: SlotRoomKey = tier === "c_level" ? "csuite" : tier === "management" ? "mgmt" : "employees";
  let plan = defaultOfficeLayout();
  try { if (roster.layout) plan = normalizeOfficeLayout(JSON.parse(roster.layout)); } catch { /* use default office plan */ }
  for (const room of [preferred, ...workstationRoomKeys(plan).filter(key => key !== preferred)]) {
    const capacity = slotCount(plan, room);
    const taken = new Set(roster.active.filter(agent => agent.room === room)
      .map(agent => agent.deskIndex).filter(index => index >= 0 && index < capacity));
    if (taken.size >= capacity) continue;
    let deskIndex = 0;
    while (taken.has(deskIndex)) deskIndex += 1;
    if (!slotSeat(plan, room, deskIndex) || deskIndex >= capacity) {
      const label = roomWorkstationLabel(plan, room);
      return { ok: false, error: `There is no free workstation in ${label}. Add one on /floorplan or move a bot to another room.` };
    }
    return { ok: true, data: { room, deskIndex } };
  }
  return { ok: false, error: "There are no available workstations for a new bot. Add a workstation on /floorplan or move a bot to another room." };
}

function newStaffRow(input: StaffProfile, seat: { room: string; deskIndex: number }, count: number) {
  const { name, title, department, tier, gender } = input;
  const rank: Rank = tier === "c_level" ? "director" : tier === "management" ? "manager" : "staff";
  const automatic = AVATAR_LOOKS[count % AVATAR_LOOKS.length];
  const look = gender ? AVATAR_LOOKS.find(l => l.affinity === gender) ?? automatic : automatic;
  return {
    name, title, tier, rank, department, room: seat.room, deskIndex: seat.deskIndex,
    modelId: null, persona: "", avatar: look.id, gender: gender ?? look.affinity,
    accent: "#4fcb9b", shirtColor: defaultShirtColorForTier(tier), hairColor: intToHex(look.hair),
    isOwner: false, shiftStartMin: 540, breakStartMin: 780, workMinutes: 540, breakMinutes: 60,
    overtimeMinutes: 0, lunchVenue: "cafeteria", breakfast: true, smoker: false, sortOrder: count,
  };
}

export async function createStaffAgent(input: StaffProfile, repo: ProfileRepository): Promise<ActionResult<{ id: number }>> {
  await repo.prepare();
  const departments = await repo.departments();
  if (!departments.some(row => row.name === input.department)) return { ok: false, error: "Choose an existing department." };
  const roster = await repo.roster();
  if (roster.names.some(row => row.name.trim().toLowerCase() === input.name.toLowerCase())) {
    return { ok: false, error: "That bot name is already in use." };
  }
  const seat = findDesk(input.tier, roster);
  if (!seat.ok) return seat;
  const created = await repo.insert(newStaffRow(input, seat.data, roster.active.length));
  return { ok: true, data: { id: created.id } };
}
