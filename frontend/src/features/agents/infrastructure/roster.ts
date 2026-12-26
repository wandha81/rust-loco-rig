import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agents, agentSkills } from "@/platform/db/schema/index";
import { deriveRank, isRank } from "@/shared/rank";
import type { Tier, Venue } from "../domain/profile";
import type { AgentRosterDTO } from "../domain/roster-dto";

const TIERS: Tier[] = ["c_level", "management", "employee", "concierge", "security"];

export const agentRosterRepository = {
  async listRoster(): Promise<AgentRosterDTO[]> {
    const [agentRows, linkRows] = await Promise.all([
      db.select().from(agents).where(eq(agents.isRetired, false)).orderBy(asc(agents.sortOrder), asc(agents.id)),
      db.select().from(agentSkills),
    ]);

    return agentRows.map((a) => ({
      id: a.id,
      name: a.name,
      title: a.title,
      tier: TIERS.includes(a.tier as Tier) ? (a.tier as Tier) : "employee",
      rank: isRank(a.rank) ? a.rank : deriveRank(a.tier, a.isOwner),
      department: a.department,
      room: a.room,
      deskIndex: a.deskIndex,
      modelId: a.modelId,
      persona: a.persona,
      gender: a.gender,
      avatar: a.avatar,
      accent: a.accent,
      shirtColor: a.shirtColor,
      hairColor: a.hairColor,
      isOwner: a.isOwner,
      shiftStartMin: a.shiftStartMin,
      breakStartMin: a.breakStartMin,
      workMinutes: a.workMinutes,
      breakMinutes: a.breakMinutes,
      overtimeMinutes: a.overtimeMinutes,
      lunchVenue: (a.lunchVenue === "restaurant" ? "restaurant" : "cafeteria") as Venue,
      breakfast: a.breakfast,
      smoker: a.smoker,
      sortOrder: a.sortOrder,
      skillIds: linkRows.filter((l) => l.agentId === a.id).map((l) => l.skillId),
    }));
  },
};
