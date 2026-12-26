import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { agentSkills, skills } from "@/platform/db/schema/index";
import { isRank, RANK_META, RANKS, type Rank } from "@/shared/rank";;
import { isSkillSlug, type SkillPlaybookPointer } from "@/features/knowledge";
import { envValue } from "@/platform/config/env";

/** Server-side prompt projection: never read or serialize the playbook body. */
export async function loadSkillPlaybookPointers(agentId: number, rank: Rank) {
  if (envValue("SDLC_SKILLS_DISCLOSURE_ENABLED") !== "true" || !isRank(rank)) return undefined;
  const { db } = await import("@/platform/db/client");
  const audience = RANKS.filter((candidate) => RANK_META[candidate].level >= RANK_META[rank].level);
  // A skill has a playbook when it points at a managed SKILL.md file (the file is the body's
  // source of truth) or still carries the legacy bounded database body before the storage
  // backfill moves it. The body itself is never read here — activation loads it on demand.
  const rows = await db.select({ id: skills.id, slug: skills.slug, audience: skills.playbookAudience }).from(agentSkills)
    .innerJoin(skills, eq(agentSkills.skillId, skills.id)).where(and(eq(agentSkills.agentId, agentId), inArray(skills.playbookAudience, audience),
      sql`(${skills.skillFilePath} IS NOT NULL OR (length(trim(${skills.playbookMarkdown})) > 0 AND length(${skills.playbookMarkdown}) <= 32000))`));
  const pointers = new Map<number, SkillPlaybookPointer>();
  for (const row of rows) if (row.slug && isSkillSlug(row.slug) && isRank(row.audience)) pointers.set(row.id, { slug: row.slug, audience: row.audience });
  return pointers;
}
