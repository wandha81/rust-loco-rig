import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { AVATAR_LOOKS } from "@/shared/avatar";
import { defaultOfficeLayout, normalizeOfficeLayout, roomWorkstationLabel, slotCount, slotSeat,
  workstationRoomKeys, type DepartmentDTO, type SlotRoomKey } from "@/features/workspace";
import { ensureDepartmentBackfill } from "@/features/workspace/server/seed-actions";
import { Rank } from "@/shared/rank";;
import type { Tier } from "../domain/profile";
import type { ToolAuthorizationPrincipal } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { assertRimoraApiEnabled, requireRimoraActiveAgent as requireActiveAgent, requireRimoraRanks as requireRanks, isRimoraCSuiteRank } from "@/features/tooling";
import type { AgentCreateInput, AgentUpdateInput } from "../domain/rimora-agent-types";

const C_SUITE_RANKS: Pick<ReadonlySet<Rank>, "has"> = { has: isRimoraCSuiteRank };

/** Reads the departments master (first read in a process runs the legacy-plan backfill). */
export async function loadDepartments(): Promise<DepartmentDTO[]> {
  await ensureDepartmentBackfill();
  const rows = await db.select().from(s.departments).orderBy(asc(s.departments.name));
  return rows.map((row) => ({ id: row.id, name: row.name, requiredBots: row.requiredBots }));
}

export async function listRimoraAgents(args: { department?: string; limit: number; offset: number }) {
  assertRimoraApiEnabled();
  const [agentRows, skillLinks] = await Promise.all([
    db.select({
      id: s.agents.id,
      name: s.agents.name,
      title: s.agents.title,
      tier: s.agents.tier,
      rank: s.agents.rank,
      department: s.agents.department,
      room: s.agents.room,
      isOwner: s.agents.isOwner,
    })
      .from(s.agents)
      .where(args.department
        ? and(eq(s.agents.isRetired, false), eq(s.agents.department, args.department))
        : eq(s.agents.isRetired, false))
      .orderBy(asc(s.agents.sortOrder), asc(s.agents.id))
      .limit(args.limit)
      .offset(args.offset),
    db.select().from(s.agentSkills),
  ]);
  const byAgent = new Map<number, number[]>();
  for (const link of skillLinks) {
    const list = byAgent.get(link.agentId) ?? [];
    list.push(link.skillId);
    byAgent.set(link.agentId, list);
  }
  return agentRows.map((row) => ({ ...row, skillIds: byAgent.get(row.id) ?? [] }));
}

export async function createRimoraAgent(args: AgentCreateInput, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  requireRanks(actor, new Set<Rank>(["ceo", "cfo", "cto", "coo", "director"]), "Only C-suite or Director bots may add new roster bots.");
  const departments = await loadDepartments();
  const department = departments.find((row) => row.name === args.department);
  if (!department) {
    throw new ToolExecutionError("validation", "Choose an existing department name.");
  }
  const [activeAgents, allNames, layoutRows] = await Promise.all([
    db.select({ id: s.agents.id, room: s.agents.room, deskIndex: s.agents.deskIndex }).from(s.agents).where(eq(s.agents.isRetired, false)),
    db.select({ name: s.agents.name }).from(s.agents),
    db.select({ value: s.assistantSettings.value }).from(s.assistantSettings).where(eq(s.assistantSettings.key, "office_layout")).limit(1),
  ]);
  if (allNames.some((row) => row.name.trim().toLowerCase() === args.name.toLowerCase())) {
    throw new ToolExecutionError("conflict", "That bot name is already in use.");
  }
  let officeLayout = defaultOfficeLayout();
  try { if (layoutRows[0]?.value) officeLayout = normalizeOfficeLayout(JSON.parse(layoutRows[0].value)); } catch { /* use default */ }
  const preferredRoom: SlotRoomKey = args.tier === "c_level" ? "csuite" : args.tier === "management" ? "mgmt" : "employees";
  const roomKey = [preferredRoom, ...workstationRoomKeys(officeLayout).filter((room) => room !== preferredRoom)]
    .find((room) => {
      const cap = slotCount(officeLayout, room);
      const taken = new Set(activeAgents.filter((a) => a.room === room).map((a) => a.deskIndex).filter((i) => i >= 0 && i < cap));
      return taken.size < cap;
    });
  if (!roomKey) {
    throw new ToolExecutionError("validation", "No available workstation exists in the office floor plan.");
  }
  const capacity = slotCount(officeLayout, roomKey);
  const taken = new Set(activeAgents.filter((a) => a.room === roomKey).map((a) => a.deskIndex).filter((i) => i >= 0 && i < capacity));
  let deskIndex = 0;
  while (taken.has(deskIndex)) deskIndex += 1;
  const seat = slotSeat(officeLayout, roomKey, deskIndex);
  if (!seat || deskIndex >= capacity) {
    throw new ToolExecutionError("validation", `No free workstation in ${roomWorkstationLabel(officeLayout, roomKey)}.`);
  }
  const rank: Rank = args.rank ?? (args.tier === "c_level" ? "director" : args.tier === "management" ? "manager" : "staff");
  const look = args.gender
    ? AVATAR_LOOKS.find((l) => l.affinity === args.gender) ?? AVATAR_LOOKS[activeAgents.length % AVATAR_LOOKS.length]
    : AVATAR_LOOKS[activeAgents.length % AVATAR_LOOKS.length];
  const [created] = await db.insert(s.agents).values({
    name: args.name,
    title: args.title,
    department: args.department,
    departmentId: department.id,
    tier: args.tier as Tier,
    rank,
    room: roomKey,
    deskIndex,
    persona: args.persona ?? "",
    gender: args.gender ?? look.affinity,
    avatar: look.id,
    sortOrder: activeAgents.length + 1,
  }).returning({ id: s.agents.id });
  return { id: created.id, name: args.name, rank, room: roomKey };
}

export async function updateRimoraAgent(args: AgentUpdateInput, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  requireRanks(actor, new Set<Rank>(["ceo", "cfo", "cto", "coo", "director"]), "Only C-suite or Director bots may update roster profiles.");
  const allAgents = await db.select({
    id: s.agents.id,
    name: s.agents.name,
    rank: s.agents.rank,
    isOwner: s.agents.isOwner,
    isRetired: s.agents.isRetired,
  }).from(s.agents);
  const target = allAgents.find((a) => a.id === args.id);
  if (!target || target.isRetired) throw new ToolExecutionError("not_found", "That bot is not on the active roster.");
  if (args.name && allAgents.some((a) => a.id !== args.id && a.name.trim().toLowerCase() === args.name!.toLowerCase())) {
    throw new ToolExecutionError("conflict", "That bot name is already in use.");
  }
  let departmentId: number | null = null;
  if (args.department) {
    const departments = await loadDepartments();
    const department = departments.find((row) => row.name === args.department);
    if (!department) {
      throw new ToolExecutionError("validation", "Choose an existing department name.");
    }
    departmentId = department.id;
  }
  if (args.rank !== undefined) {
    if (target.isOwner && args.rank !== "ceo") throw new ToolExecutionError("denied", "The workspace owner-CEO cannot be demoted.");
    if (!target.isOwner && args.rank === "ceo") throw new ToolExecutionError("denied", "Only the workspace owner may hold the CEO rank.");
  }

  await db.transaction(async (tx) => {
    const patch: Partial<typeof s.agents.$inferInsert> = {};
    if (args.name !== undefined) patch.name = args.name;
    if (args.title !== undefined) patch.title = args.title;
    if (args.department !== undefined) {
      patch.department = args.department;
      patch.departmentId = departmentId;
    }
    if (args.rank !== undefined) patch.rank = args.rank;
    if (args.persona !== undefined) patch.persona = args.persona;
    if (Object.keys(patch).length > 0) {
      await tx.update(s.agents).set(patch).where(eq(s.agents.id, args.id));
    }
    if (args.skillIds !== undefined) {
      const valid = args.skillIds.length
        ? await tx.select({ id: s.skills.id }).from(s.skills).where(inArray(s.skills.id, args.skillIds))
        : [];
      await tx.delete(s.agentSkills).where(eq(s.agentSkills.agentId, args.id));
      if (valid.length) {
        await tx.insert(s.agentSkills).values(valid.map((row) => ({ agentId: args.id, skillId: row.id })));
      }
    }
    if (args.directive !== undefined) {
      const key = `bot_directive:${args.id}`;
      if (!args.directive) {
        await tx.delete(s.assistantSettings).where(eq(s.assistantSettings.key, key));
      } else {
        await tx.insert(s.assistantSettings).values({ key, value: args.directive, updatedAt: new Date() })
          .onConflictDoUpdate({ target: s.assistantSettings.key, set: { value: args.directive, updatedAt: new Date() } });
      }
    }
  });
  return { id: args.id, name: args.name ?? target.name, rank: args.rank ?? target.rank };
}

export async function removeRimoraAgent(args: { id: number }, principal: ToolAuthorizationPrincipal): Promise<{ id: number; retired: true }> {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  requireRanks(actor, C_SUITE_RANKS, "Only C-suite bots may retire a roster bot.");
  if (args.id === actor.id) throw new ToolExecutionError("denied", "A bot cannot retire itself.");
  const [target] = await db
    .select({ id: s.agents.id, isOwner: s.agents.isOwner, isRetired: s.agents.isRetired })
    .from(s.agents).where(eq(s.agents.id, args.id)).limit(1);
  if (!target || target.isRetired) throw new ToolExecutionError("not_found", "That bot is no longer active.");
  if (target.isOwner) throw new ToolExecutionError("denied", "The workspace owner-CEO cannot be retired.");
  await db.transaction(async (tx) => {
    await tx.delete(s.projectMembers).where(eq(s.projectMembers.agentId, args.id));
    await tx.update(s.projects).set({ leadId: null }).where(eq(s.projects.leadId, args.id));
    await tx.update(s.agents).set({ isRetired: true }).where(eq(s.agents.id, args.id));
  });
  return { id: args.id, retired: true };
}
