import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agentSkills, agents, aiModels, assistantSettings, departments, skills } from "@/platform/db/schema/index";
import { ensureDepartmentBackfill, ensureSeed } from "@/features/workspace/server/seed-actions";
import type { DepartmentDTO } from "@/features/workspace";
import type { ProfileRepository } from "../application/profiles";

async function getDepartmentPlan(): Promise<DepartmentDTO[]> {
  await ensureDepartmentBackfill();
  const rows = await db.select().from(departments).orderBy(asc(departments.name));
  return rows.map((row) => ({ id: row.id, name: row.name, requiredBots: row.requiredBots }));
}

export const profileRepository: ProfileRepository = {
  prepare: ensureSeed,
  departments: getDepartmentPlan,
  async targets() {
    return db.select({ id: agents.id, name: agents.name, isRetired: agents.isRetired }).from(agents);
  },
  transaction(edit) {
    return db.transaction(async tx => edit({
      async model(id) {
        const [model] = await tx.select({ id: aiModels.id }).from(aiModels).where(eq(aiModels.id, id));
        return model?.id ?? null;
      },
      async knownSkills(ids) {
        const rows = await tx.select({ id: skills.id }).from(skills).where(inArray(skills.id, ids));
        return rows.map(row => row.id);
      },
      async writeProfile(id, input, modelId) {
        const [department] = await tx
          .select({ id: departments.id })
          .from(departments)
          .where(eq(departments.name, input.department))
          .limit(1);
        await tx.update(agents).set({
          name: input.name, department: input.department, departmentId: department?.id ?? null,
          title: input.title, persona: input.persona,
          gender: input.gender, avatar: input.avatar,
          ...(input.shirtColor !== undefined ? { shirtColor: input.shirtColor } : {}),
          ...(input.hairColor !== undefined ? { hairColor: input.hairColor } : {}),
          ...(input.accent !== undefined ? { accent: input.accent } : {}),
          modelId, shiftStartMin: input.shiftStartMin, breakStartMin: input.breakStartMin,
          overtimeMinutes: input.overtimeMinutes, lunchVenue: input.lunchVenue, breakfast: input.breakfast, smoker: input.smoker,
        }).where(eq(agents.id, id));
      },
      async assignedSkills(id) {
        const rows = await tx.select({ id: agentSkills.skillId }).from(agentSkills).where(eq(agentSkills.agentId, id));
        return rows.map(row => row.id);
      },
      async replaceSkills(id, ids) {
        await tx.delete(agentSkills).where(eq(agentSkills.agentId, id));
        if (ids.length) await tx.insert(agentSkills).values(ids.map(skillId => ({ agentId: id, skillId })));
      },
    }));
  },
  async roster() {
    const [active, names, settings] = await Promise.all([
      db.select({ id: agents.id, room: agents.room, deskIndex: agents.deskIndex }).from(agents).where(eq(agents.isRetired, false)),
      db.select({ name: agents.name }).from(agents),
      db.select({ value: assistantSettings.value }).from(assistantSettings).where(eq(assistantSettings.key, "office_layout")).limit(1),
    ]);
    return { active, names, layout: settings[0]?.value };
  },
  insert(row) {
    return db.transaction(async tx => {
      const [created] = await tx.insert(agents).values(row).returning({ id: agents.id });
      if (row.department) {
        const [department] = await tx
          .select({ id: departments.id })
          .from(departments)
          .where(eq(departments.name, row.department))
          .limit(1);
        if (department) await tx.update(agents).set({ departmentId: department.id }).where(eq(agents.id, created.id));
      }
      return created;
    });
  },
};
