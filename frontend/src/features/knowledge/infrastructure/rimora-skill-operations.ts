import "server-only";
import { and, asc, eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { resolveSkillDefinition, validateSkillInput } from "../domain/skill";
import { deleteSkillFile, loadSkillBody } from "./skills-storage";
import { isRank, rankLevel, type Rank } from "@/shared/rank";;
import type { ToolAuthorizationPrincipal } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { assertRimoraApiEnabled, requireRimoraActiveAgent as requireActiveAgent, requireRimoraRanks as requireRanks, isRimoraManagementRank, isRimoraHigherManagementRank } from "@/features/tooling";
import type { SkillCreateInput, SkillUpdateInput } from "../domain/rimora-skill-types";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.knowledge.infrastructure.rimora-skill-operations");
const MANAGEMENT_RANKS: Pick<ReadonlySet<Rank>, "has"> = { has: isRimoraManagementRank };
const HIGHER_MGMT_RANKS: Pick<ReadonlySet<Rank>, "has"> = { has: isRimoraHigherManagementRank };

export async function listRimoraSkills(args: { limit: number; offset: number }) {
  assertRimoraApiEnabled();
  const [skillRows, assignRows] = await Promise.all([
    db.select().from(s.skills).orderBy(asc(s.skills.name)).limit(args.limit).offset(args.offset),
    db.select({ skillId: s.agentSkills.skillId }).from(s.agentSkills),
  ]);
  const counts = new Map<number, number>();
  for (const row of assignRows) counts.set(row.skillId, (counts.get(row.skillId) ?? 0) + 1);
  return skillRows.map((row) => ({
    id: row.id,
    name: row.name,
    category: row.category,
    definition: resolveSkillDefinition(row.name, row.definition),
    slug: row.slug ?? null,
    agentCount: counts.get(row.id) ?? 0,
  }));
}

export async function createRimoraSkill(args: SkillCreateInput, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  requireRanks(actor, MANAGEMENT_RANKS, "Only management and leadership bots may create skills.");
  const existing = await db.select({ name: s.skills.name }).from(s.skills);
  if (existing.some((row) => row.name.toLowerCase() === args.name.toLowerCase())) {
    throw new ToolExecutionError("conflict", "A skill with that name already exists.");
  }
  const [row] = await db.insert(s.skills).values(args).returning();
  return { id: row.id, name: row.name, category: row.category, definition: row.definition };
}

export async function updateRimoraSkill(args: SkillUpdateInput, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  requireRanks(actor, MANAGEMENT_RANKS, "Only management and leadership bots may update skills.");
  const allSkills = await db.select().from(s.skills);
  const current = allSkills.find((row) => row.id === args.id);
  if (!current) throw new ToolExecutionError("not_found", "That skill no longer exists.");
  const merged = validateSkillInput({
    name: args.name ?? current.name,
    category: args.category ?? current.category,
    definition: args.definition ?? current.definition,
  });
  if (merged.error) throw new ToolExecutionError("validation", Object.values(merged.fields).join(" ") || merged.error);
  if (allSkills.some((row) => row.id !== args.id && row.name.toLowerCase() === merged.value.name.toLowerCase())) {
    throw new ToolExecutionError("conflict", "Another skill already uses that name.");
  }
  const [row] = await db.update(s.skills).set(merged.value).where(eq(s.skills.id, args.id)).returning();
  return { id: row.id, name: row.name, category: row.category, definition: row.definition };
}

export async function deleteRimoraSkill(args: { id: number }, principal: ToolAuthorizationPrincipal): Promise<{ id: number; deleted: true }> {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  requireRanks(actor, HIGHER_MGMT_RANKS, "Only higher management (GM and above) may remove skills.");
  const [existing] = await db.select({ id: s.skills.id, skillFilePath: s.skills.skillFilePath }).from(s.skills).where(eq(s.skills.id, args.id)).limit(1);
  if (!existing) throw new ToolExecutionError("not_found", "That skill no longer exists.");
  await db.delete(s.agentSkills).where(eq(s.agentSkills.skillId, args.id));
  await db.delete(s.skills).where(eq(s.skills.id, args.id));
  // Catalogue first, then best-effort cleanup of the managed SKILL.md slot (confined to
  // the skills root by the storage layer; an orphan file is safer than a dangling row).
  if (existing.skillFilePath) {
    const removed = await deleteSkillFile(existing.skillFilePath);
    if (!removed) log.error("rimora_skills_delete_managed_skill_md_cleanup_failed", { detail: existing.skillFilePath });
  }
  return { id: args.id, deleted: true };
}

export async function activateRimoraSkill(args: { slug: string }, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  const [row] = await db
    .select({
      id: s.skills.id,
      name: s.skills.name,
      slug: s.skills.slug,
      category: s.skills.category,
      definition: s.skills.definition,
      specDescription: s.skills.specDescription,
      playbookMarkdown: s.skills.playbookMarkdown,
      skillFilePath: s.skills.skillFilePath,
      audience: s.skills.playbookAudience,
    })
    .from(s.agentSkills)
    .innerJoin(s.skills, eq(s.agentSkills.skillId, s.skills.id))
    .where(and(eq(s.agentSkills.agentId, actor.id), eq(s.skills.slug, args.slug)))
    .limit(1);
  if (!row?.slug) throw new ToolExecutionError("not_found", "No assigned skill with that slug.");
  const audience = isRank(row.audience) ? row.audience : "staff";
  if (rankLevel(audience) > rankLevel(actor.rank)) throw new ToolExecutionError("denied", "That skill's playbook is scoped above your rank.");
  // The managed SKILL.md file is the source of truth when the row points at one; a file
  // that cannot be read fails closed rather than falling back to a stale copy.
  const body = await loadSkillBody({ skillFilePath: row.skillFilePath, playbookMarkdown: row.playbookMarkdown });
  if (row.skillFilePath && body === null) throw new ToolExecutionError("not_found", "That skill's playbook file is unavailable.");
  const resources = await db
    .select({ path: s.skillResources.relativePath, kind: s.skillResources.kind, byteLength: s.skillResources.byteLength })
    .from(s.skillResources)
    .where(eq(s.skillResources.skillId, row.id))
    .orderBy(asc(s.skillResources.relativePath))
    .limit(64);
  return {
    slug: row.slug,
    name: row.name,
    description: (row.specDescription ?? row.definition).trim(),
    category: row.category,
    playbookMarkdown: (body ?? "").trim(),
    resources: resources.map(({ path, kind, byteLength }) => ({ path, kind, byteLength })),
  };
}
