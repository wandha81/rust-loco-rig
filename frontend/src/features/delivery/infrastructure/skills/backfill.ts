import "server-only";
import { eq } from "drizzle-orm";
import { stringify } from "yaml";
import { skills } from "@/platform/db/schema/index";
import { isSkillSlug, MAX_SKILL_FILE_BYTES } from "@/features/knowledge";
import { deriveSkillSlug, skillBodyOf } from "./frontmatter";
import { isManagedSkillRelPath, managedSkillRelPath, readSkillFile, writeSkillFileAtomic } from "@/features/knowledge/server/skill-storage-actions";

/**
 * Idempotent storage backfill: move existing database-backed `SKILL.md` bodies into managed
 * files under the skills root and point `skill_file_path` at them, clearing the database
 * copy only after the file is safely on disk. Safe to run any number of times — rows that
 * are already file-backed, rows with nothing to migrate and rows that cannot be migrated
 * safely (slug collisions, malformed paths, unsafe or oversized bodies) are left exactly as
 * they are and reported, so no skill disappears and no custom content is discarded. Rows
 * that stay database-backed keep serving through the legacy read path.
 *
 * Slug precedence mirrors `skills:sync`: a row that already carries a valid AgentSkills slug
 * claims `<slug>/SKILL.md` first; a slug-less row only migrates when its derived slug is
 * unambiguous and unclaimed.
 */

export interface SkillStorageBackfillSummary {
  /** Legacy database body written to a fresh managed file; row now file-backed. */
  migrated: number;
  /** File-backed row whose file was missing while the database still held the body → file rewritten from it. */
  restored: number;
  /** File-backed row whose file already matched the database copy → stale copy cleared. */
  cleared: number;
  /** File-backed rows verified as already consistent — no change. */
  already: number;
  /** Rows intentionally left untouched (see `conflicts`). */
  skipped: number;
  /** Human-readable reasons for every skipped row; empty means a clean run. */
  conflicts: string[];
}

const MAX_BODY_CHARS = 32000;

function safeEntries(metadataJson: string | null): Record<string, string> {
  if (!metadataJson) return {};
  try {
    const parsed: unknown = JSON.parse(metadataJson);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const entries: Record<string, string> = {};
    let count = 0;
    for (const [key, value] of Object.entries(parsed)) {
      if (count >= 32 || !key || key.length > 64 || typeof value !== "string" || value.length > 1024) continue;
      entries[key] = value;
      count++;
    }
    return entries;
  } catch {
    return {};
  }
}

/**
 * Rebuild a complete AgentSkills SKILL.md from the catalogue row's own validated fields —
 * this is how a legacy body-only `playbook_markdown` becomes a spec-shaped file without
 * inventing content. The body is preserved verbatim; advisory frontmatter is bounded and
 * anything unsafe is dropped rather than written.
 */
function reconstructSkillMd(row: {
  slug: string | null;
  name: string;
  definition: string;
  specDescription: string | null;
  license: string | null;
  compatibility: string | null;
  allowedTools: string | null;
  metadataJson: string | null;
  playbookMarkdown: string | null;
}): string {
  const slug = row.slug && isSkillSlug(row.slug) ? row.slug : null;
  if (!slug || !row.playbookMarkdown) throw new Error("Row cannot be reconstructed.");
  const description = (row.specDescription?.trim() || row.definition.trim() || row.name || slug).slice(0, 1024);
  const frontmatter: Record<string, unknown> = { name: slug, description };
  const license = row.license?.trim();
  if (license && !/[\r\n\0]/.test(license)) frontmatter.license = license.slice(0, 200);
  const compatibility = row.compatibility?.trim();
  if (compatibility && !/[\r\n\0]/.test(compatibility)) frontmatter.compatibility = compatibility.slice(0, 500);
  const allowedTools = row.allowedTools?.trim();
  if (allowedTools && !/[\r\n\0]/.test(allowedTools)) frontmatter["allowed-tools"] = allowedTools.slice(0, 500);
  const entries = safeEntries(row.metadataJson);
  if (Object.keys(entries).length) frontmatter.metadata = entries;
  const yaml = stringify(frontmatter, { lineWidth: 0 }).trimEnd();
  return `---\n${yaml}\n---\n${row.playbookMarkdown.trim()}\n`;
}

function migratable(body: string): boolean {
  return Boolean(body.trim()) && !body.includes("\0") && body.length <= MAX_BODY_CHARS
    && Buffer.byteLength(body, "utf8") <= MAX_SKILL_FILE_BYTES;
}

type Row = typeof skills.$inferSelect;

export async function backfillSkillFileStorage(): Promise<SkillStorageBackfillSummary> {
  const { db } = await import("@/platform/db/client");
  const rows = await db.select().from(skills).orderBy(skills.id);
  const summary: SkillStorageBackfillSummary = { migrated: 0, restored: 0, cleared: 0, already: 0, skipped: 0, conflicts: [] };

  const claimed = new Set<string>();
  const slugOwner = new Map<string, number>();
  const bodyRows: Row[] = [];
  for (const row of rows) {
    if (isManagedSkillRelPath(row.skillFilePath)) claimed.add(row.skillFilePath);
    if (row.slug && isSkillSlug(row.slug)) slugOwner.set(row.slug, row.id);
    if (!row.skillFilePath && row.playbookMarkdown?.trim()) bodyRows.push(row);
  }
  // Derived-slug collisions among slug-less body rows: every member of a colliding group
  // stays database-backed (the same rule `skills:sync` applies before assigning a slug).
  const derivedCounts = new Map<string, number>();
  for (const row of bodyRows) {
    if (row.slug && isSkillSlug(row.slug)) continue;
    const slug = deriveSkillSlug(row.name);
    if (slug) derivedCounts.set(slug, (derivedCounts.get(slug) ?? 0) + 1);
  }

  const clearBody = (id: number) => db.update(skills).set({ playbookMarkdown: null }).where(eq(skills.id, id));

  const migrateRow = async (row: Row, slug: string): Promise<void> => {
    const rel = managedSkillRelPath(slug);
    const body = row.playbookMarkdown!;
    await writeSkillFileAtomic(rel, reconstructSkillMd({ ...row, slug }));
    await db.update(skills)
      .set({ skillFilePath: rel, playbookMarkdown: null, ...(row.slug ? {} : { slug }) })
      .where(eq(skills.id, row.id));
    claimed.add(rel);
    slugOwner.set(slug, row.id);
    summary.migrated++;
  };

  const refuse = (row: Row, reason: string): void => {
    summary.conflicts.push(`${reason} for "${row.name}"; kept in the database.`);
    summary.skipped++;
  };

  // ---- 1) File-backed rows: the file wins; clear only an identical stale copy.
  for (const row of rows) {
    if (!row.skillFilePath) continue;
    const body = row.playbookMarkdown;
    if (!isManagedSkillRelPath(row.skillFilePath)) {
      summary.conflicts.push(`Malformed skill file path kept for "${row.name}".`);
      summary.skipped++;
      continue;
    }
    const file = await readSkillFile(row.skillFilePath);
    const fileBody = file === null ? null : skillBodyOf(file);
    if (file !== null && fileBody === null) {
      summary.conflicts.push(`Stored file for "${row.name}" is not a valid SKILL.md; left untouched.`);
      summary.skipped++;
      continue;
    }
    if (fileBody !== null) {
      if (body?.trim()) {
        if (fileBody === body.trim()) {
          await clearBody(row.id);
          summary.cleared++;
        } else {
          summary.conflicts.push(`File and database body differ for "${row.name}"; left untouched.`);
          summary.skipped++;
        }
      } else {
        summary.already++;
      }
      continue;
    }
    if (body?.trim()) {
      if (!migratable(body)) {
        summary.conflicts.push(`File missing and database body is unsafe or oversized for "${row.name}"; left untouched.`);
        summary.skipped++;
        continue;
      }
      const pathSlug = row.skillFilePath.split("/")[0];
      await writeSkillFileAtomic(row.skillFilePath, reconstructSkillMd({ ...row, slug: row.slug && isSkillSlug(row.slug) ? row.slug : pathSlug }));
      await clearBody(row.id);
      summary.restored++;
      continue;
    }
    summary.conflicts.push(`File missing for "${row.name}" and no database body to restore.`);
    summary.skipped++;
  }

  // ---- 2) Legacy database-backed bodies, explicit slugs first, then unambiguous derives.
  for (const row of bodyRows) {
    const body = row.playbookMarkdown!;
    if (!migratable(body)) {
      refuse(row, "Database body is unsafe or oversized");
      continue;
    }
    if (row.slug && isSkillSlug(row.slug)) {
      if (claimed.has(managedSkillRelPath(row.slug)) || (slugOwner.get(row.slug) !== row.id && slugOwner.has(row.slug))) {
        refuse(row, "Slug already claimed");
        continue;
      }
      await migrateRow(row, row.slug);
      continue;
    }
    const slug = deriveSkillSlug(row.name);
    if (!slug) {
      refuse(row, "No safe AgentSkills name");
      continue;
    }
    if ((derivedCounts.get(slug) ?? 0) > 1) {
      refuse(row, `Derived name "${slug}" is ambiguous`);
      continue;
    }
    if (claimed.has(managedSkillRelPath(slug)) || slugOwner.has(slug)) {
      refuse(row, `Derived name "${slug}" is already taken`);
      continue;
    }
    await migrateRow(row, slug);
  }

  return summary;
}
