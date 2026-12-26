import "server-only";
import { eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import { agentSkills, skills } from "@/platform/db/schema/index";
import { MAX_SKILL_DEFINITION, validateSkillInput } from "../domain/skill";
import { parseSkillUpload } from "@/features/delivery/server/harness-actions";
import { deleteSkillFile, managedSkillRelPath, readSkillFile, writeSkillFileAtomic } from "./skills-storage";
import type { ActionResult } from "@/shared/result";
import type { SkillDTO } from "../domain/knowledge-dto";
import type { SkillDraft } from "../application/skills";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.knowledge.infrastructure.skills");
/**
 * Server-side create/update/delete for skill catalogue rows, shared by the `/skills` console
 * action and (later) any other caller. The optional `skillFile` is the raw text of an
 * uploaded `SKILL.md`: it is validated on the server against the AgentSkills rules and this
 * repository's limits, its canonical `name` (slug) is the only thing allowed to influence
 * where the file is written, and the row stores just a relative `<slug>/SKILL.md` reference.
 * Ordering is fail-closed: the file lands atomically before the row references it, and a
 * failed catalogue write rolls the file back, so a failure never leaves a replaced body or
 * a dangling reference behind.
 */

const isInt = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);

export interface SkillSaveInput {
  id?: number | null;
  name: string;
  category: string;
  definition: string;
  /** Raw text of an uploaded SKILL.md; validated server-side, never trusted as a path. */
  skillFile?: string | null;
}

type ParsedUpload = ReturnType<typeof parseSkillUpload>;

/** Field-level validation shared by every caller; `fields` is empty when the input is usable. */
async function validateWithUpload(input: SkillSaveInput): Promise<{
  value: ReturnType<typeof validateSkillInput>["value"];
  upload: ParsedUpload | null;
  fields: Record<string, string>;
}> {
  const { value, fields } = validateSkillInput(input);
  const merged: Record<string, string> = { ...fields };
  let upload: ParsedUpload | null = null;
  if (input.skillFile != null && input.skillFile !== "") {
    try {
      // The registered-tool set bounds `metadata.recommended_tools` (advisory only) — the
      // same gate `skills:sync` applies to repository bundles.
      const { TOOLS } = await import("@/ai/tools/registry");
      upload = parseSkillUpload(input.skillFile, new Set(TOOLS.map((tool) => tool.name)));
    } catch (err) {
      merged.skillFile = err instanceof Error && err.message ? err.message : "The SKILL.md file is not valid.";
    }
  }
  return { value, upload, fields: merged };
}

/** Creates a skill, or updates it in place when `id` is given; attaches/replaces SKILL.md when `skillFile` is provided. */
export async function saveSkillRecord(input: SkillSaveInput): Promise<ActionResult<SkillDTO>> {
  const { value, upload, fields } = await validateWithUpload(input);
  if (Object.keys(fields).length) return { ok: false, error: "Check the highlighted fields.", fields };
  const id = input.id == null || !isInt(input.id) ? null : input.id;

  try {
    const existing = await db.select().from(skills);
    const clash = existing.find((row) => row.name.toLowerCase() === value.name.toLowerCase() && row.id !== id);
    if (clash) return { ok: false, error: "That skill already exists.", fields: { name: "Another skill already uses this name." } };

    let rel: string | null = null;
    if (upload) {
      const slugClash = existing.find((row) => row.slug === upload.slug && row.id !== id);
      if (slugClash) {
        return { ok: false, error: "That skill already exists.", fields: { skillFile: `Another skill already uses the AgentSkills name "${upload.slug}".` } };
      }
      if (id !== null) {
        const target = existing.find((row) => row.id === id);
        if (!target) return { ok: false, error: "That skill no longer exists." };
        if (target.slug && target.slug !== upload.slug) {
          return { ok: false, error: "Check the highlighted fields.", fields: { skillFile: `The file's name must match this skill's AgentSkills name (${target.slug}).` } };
        }
      }
      rel = managedSkillRelPath(upload.slug);
    }

    // File first, then the row: a reader can only ever reach a file that already exists.
    let previousBody: string | null = null;
    let wroteNewFile = false;
    if (upload && rel) {
      previousBody = await readSkillFile(rel);
      await writeSkillFileAtomic(rel, input.skillFile as string);
      wroteNewFile = previousBody === null;
    }

    try {
      if (id === null) {
        // Without a form definition, the file's description seeds the prompt line — the
        // same rule `skills:sync` applies when it imports a new bundle.
        const definition = value.definition || (upload ? upload.description.slice(0, MAX_SKILL_DEFINITION) : "");
        const [row] = await db.insert(skills).values({
          ...value,
          definition,
          ...(upload && rel ? {
            slug: upload.slug,
            skillFilePath: rel,
            playbookMarkdown: null,
            playbookAudience: "staff",
            license: upload.license,
            compatibility: upload.compatibility,
            allowedTools: upload.allowedTools,
            metadataJson: JSON.stringify(upload.metadata.entries),
            specDescription: upload.specDescription,
          } : {}),
        }).returning();
        return { ok: true, data: { ...row, agentCount: 0 } };
      }

      if (!existing.some((row) => row.id === id)) return { ok: false, error: "That skill no longer exists." };
      const [row] = await db.update(skills).set({
        ...value,
        ...(upload && rel ? {
          slug: upload.slug,
          skillFilePath: rel,
          playbookMarkdown: null,
          license: upload.license,
          compatibility: upload.compatibility,
          allowedTools: upload.allowedTools,
          metadataJson: JSON.stringify(upload.metadata.entries),
          specDescription: upload.specDescription,
        } : {}),
      }).where(eq(skills.id, id)).returning();
      const assignments = await db.select({ agentId: agentSkills.agentId }).from(agentSkills).where(eq(agentSkills.skillId, id));
      return { ok: true, data: { ...row, agentCount: assignments.length } };
    } catch (writeError) {
      // Roll the file back so a failed catalogue write never leaves a replaced body behind.
      if (upload && rel) {
        try {
          if (wroteNewFile) await deleteSkillFile(rel);
          else if (previousBody !== null) await writeSkillFileAtomic(rel, previousBody);
        } catch (rollbackError) {
          log.error("saveskill_file_rollback_failed", { error: rollbackError });
        }
      }
      throw writeError;
    }
  } catch (err) {
    log.error("saveskill_failed", { error: err });
    return { ok: false, error: "The skill could not be saved. Please try again." };
  }
}

/** Removes a skill and every assignment of it; the bots and their other skills stay. */
export async function deleteSkillRecord(id: unknown): Promise<ActionResult> {
  if (!isInt(id)) return { ok: false, error: "Unknown skill." };
  try {
    const [existing] = await db.select({ skillFilePath: skills.skillFilePath }).from(skills).where(eq(skills.id, id)).limit(1);
    // Catalogue first: an orphaned file is inert, a dangling reference would break readers.
    await db.delete(agentSkills).where(eq(agentSkills.skillId, id));
    await db.delete(skills).where(eq(skills.id, id));
    if (existing?.skillFilePath) {
      const removed = await deleteSkillFile(existing.skillFilePath);
      if (!removed) log.error("deleteskill_managed_skill_md_cleanup_failed", { detail: existing.skillFilePath });
    }
    return { ok: true, data: null };
  } catch (err) {
    log.error("deleteskill_failed", { error: err });
    return { ok: false, error: "The skill could not be removed. Please try again." };
  }
}

/** The record helpers above, bound behind the application port. */
export const skillRepository = {
  save: (input: SkillDraft) => saveSkillRecord(input),
  remove: (id: number) => deleteSkillRecord(id),
};
