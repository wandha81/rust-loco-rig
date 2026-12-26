import "server-only";
import { asc } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { skills } from "@/platform/db/schema/index";
import type { SkillDTO } from "../domain/knowledge-dto";

export const skillQueryRepository = {
  async listSkills(agentCountBySkillId: Map<number, number>): Promise<SkillDTO[]> {
    const rows = await db
      .select({
        id: skills.id,
        name: skills.name,
        category: skills.category,
        definition: skills.definition,
        license: skills.license,
        compatibility: skills.compatibility,
        allowedTools: skills.allowedTools,
        slug: skills.slug,
        skillFilePath: skills.skillFilePath,
      })
      .from(skills)
      .orderBy(asc(skills.category), asc(skills.name));

    return rows.map((s) => ({
      id: s.id,
      name: s.name,
      category: s.category,
      definition: s.definition,
      license: s.license,
      compatibility: s.compatibility,
      allowedTools: s.allowedTools,
      slug: s.slug,
      skillFilePath: s.skillFilePath,
      agentCount: agentCountBySkillId.get(s.id) ?? 0,
    }));
  },
};
