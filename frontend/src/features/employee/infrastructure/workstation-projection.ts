import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agents, assistantSettings, employeeAccounts } from "@/platform/db/schema/index";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import { defaultOfficeLayout, normalizeOfficeLayout, isWorkstationRoom, worldSlots, type OfficeLayoutConfig } from "@/features/workspace";
import { buildOfficeRouter, officeObstacleWorld } from "@/features/workspace/ui/office/routing";
import { pointClearOfRects } from "@/features/workspace";
import { deriveRank, isRank } from "@/shared/rank";;
import type { Tier, Venue } from "@/features/agents";
import type { TourAgentDTO } from "@/features/agents";
import type { EmployeeWorkstationProjection } from "@/features/employee/types";
import type { EmployeePrincipal } from "./session";
import { getWorkspaceId } from "./admin";

const TIERS: Tier[] = ["c_level", "management", "employee", "concierge", "security"];

function toTourAgentDTO(row: {
  id: number; name: string; title: string; tier: string; rank: string | null; department: string;
  room: string; deskIndex: number; gender: string; avatar: string; accent: string; shirtColor: string;
  hairColor: string; isOwner: boolean; shiftStartMin: number; breakStartMin: number; workMinutes: number;
  breakMinutes: number; overtimeMinutes: number; lunchVenue: string; smoker: boolean; breakfast: boolean;
}): TourAgentDTO {
  return {
    id: row.id,
    name: row.name,
    title: row.title,
    tier: (TIERS.includes(row.tier as Tier) ? row.tier : "employee") as Tier,
    rank: isRank(row.rank) ? row.rank : deriveRank((TIERS.includes(row.tier as Tier) ? row.tier : "employee") as Tier, row.isOwner),
    department: row.department,
    room: row.room,
    deskIndex: row.deskIndex,
    gender: row.gender,
    avatar: row.avatar,
    accent: row.accent,
    shirtColor: row.shirtColor,
    hairColor: row.hairColor,
    isOwner: row.isOwner,
    shiftStartMin: row.shiftStartMin,
    breakStartMin: row.breakStartMin,
    workMinutes: row.workMinutes,
    breakMinutes: row.breakMinutes,
    overtimeMinutes: row.overtimeMinutes,
    lunchVenue: (row.lunchVenue === "restaurant" ? "restaurant" : "cafeteria") as Venue,
    smoker: row.smoker,
    breakfast: row.breakfast,
  };
}

/** The reduced workstation projection served to the employee view. */
export async function getEmployeeDeskProjection(principal: EmployeePrincipal): Promise<EmployeeWorkstationProjection | null> {
  await ensureSeed();
  const [botRow, layoutRow] = await Promise.all([
    db.select().from(agents).where(eq(agents.id, principal.bot.id)).limit(1),
    db.select({ value: assistantSettings.value }).from(assistantSettings)
      .where(eq(assistantSettings.key, "office_layout")).limit(1),
  ]);
  const bot = botRow[0];
  if (!bot || bot.isRetired) return null;

  let layout: OfficeLayoutConfig = defaultOfficeLayout();
  try {
    const saved = layoutRow[0]?.value;
    if (saved) layout = normalizeOfficeLayout(JSON.parse(saved));
  } catch {
    // A malformed saved layout falls back to the built-in office.
  }

  // Pin the assigned bot to a standing spot beside the desk during work hours by cloning the
  // layout with a per-request desk override — the saved layout is never mutated. A pin is legal
  // only if the spot is outside structural geometry and the bot can actually reach it from the
  // desk; otherwise it falls back to the unpinned layout (the bot walks to its desk in frame 0
  // instead of starting frozen inside a wall).
  let pinned: OfficeLayoutConfig = layout;
  if (isWorkstationRoom(layout, bot.room)) {
    const slots = worldSlots(layout, bot.room);
    const spot = slots.length ? slots[((bot.deskIndex % slots.length) + slots.length) % slots.length] : null;
    if (spot) {
      const tourBot = toTourAgentDTO(bot);
      const structural = officeObstacleWorld(layout, [tourBot]).structural;
      const router = buildOfficeRouter(layout, [tourBot]);
      const clearance = 0.31;
      for (const side of [1, -1]) {
        const px = Math.cos(spot.face) * side;
        const pz = -Math.sin(spot.face) * side;
        const bx = Math.round((spot.x + px * 1.15) * 100) / 100;
        const bz = Math.round((spot.z + pz * 1.15) * 100) / 100;
        if (!pointClearOfRects(bx, bz, structural, clearance)) continue;
        if (router([spot.x, spot.z], [bx, bz]).length === 0) continue;
        const face = Math.atan2(spot.x - bx, spot.z - bz);
        pinned = {
          ...layout,
          desks: { ...layout.desks, [String(bot.id)]: { x: bx, z: bz, rotation: (face * 180) / Math.PI } },
        };
        break;
      }
    }
  }

  const [account] = await db.select({
    employeeId: employeeAccounts.employeeId,
    fullName: employeeAccounts.fullName,
    gender: employeeAccounts.gender,
    department: employeeAccounts.department,
    title: employeeAccounts.title,
    shirtColor: employeeAccounts.shirtColor,
    hairColor: employeeAccounts.hairColor,
    accent: employeeAccounts.accent,
  }).from(employeeAccounts).where(eq(employeeAccounts.id, principal.accountId)).limit(1);
  if (!account) return null;

  return {
    workspaceLabel: await getWorkspaceId(),
    employee: account,
    bot: toTourAgentDTO(bot),
    layout: pinned,
  };
}
