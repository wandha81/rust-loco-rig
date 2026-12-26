import "server-only";
import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { skills, skillResources } from "@/platform/db/schema/index";
import { deriveSkillSlug, parseSkillBundle, skillBodyOf } from "./frontmatter";
import { managedSkillRelPath, readSkillFile, writeSkillFileAtomic } from "@/features/knowledge/server/skill-storage-actions";

type Bundle = ReturnType<typeof parseSkillBundle>;

/** A bundled read-only file from one of the skill's `references/`, `assets/` or `scripts/` dirs. */
export interface SkillResourceFile {
  relativePath: string;
  kind: "references" | "assets" | "scripts";
  contentText: string;
  contentSha256: string;
  byteLength: number;
}

export const SKILL_RESOURCE_KINDS = ["references", "assets", "scripts"] as const;
export const MAX_SKILL_RESOURCES = 64;
export const MAX_SKILL_RESOURCE_BYTES = 256_000;

function isSkillResourceKind(value: string): value is SkillResourceFile["kind"] {
  return (SKILL_RESOURCE_KINDS as readonly string[]).includes(value);
}

/** Validates a synced resource path: kind-prefixed, slash-relative, traversal-free, bounded. */
export function validateSkillResourcePath(relativePath: string, kind: SkillResourceFile["kind"]): boolean {
  if (!relativePath.startsWith(`${kind}/`) || relativePath.length > 200 || relativePath.includes("\0")) return false;
  const segments = relativePath.split("/");
  if (segments.length < 2 || segments.length > 6) return false;
  return segments.every((segment) => segment && segment !== "." && segment !== ".." && !/^[.\\]+$/.test(segment));
}

function resourceFile(file: Omit<SkillResourceFile, "contentSha256">): SkillResourceFile {
  return { ...file, contentSha256: createHash("sha256").update(file.contentText).digest("hex") };
}

/**
 * Import validated repository bundles into the catalogue.
 *
 * Storage model: the managed `SKILL.md` file under the skills root is the source of truth
 * for the playbook body. This function writes each applied bundle's file first (atomically,
 * outside the transaction) and only then updates the row — `skill_file_path` points at the
 * file and `playbook_markdown` is cleared, so the database never keeps a second copy of the
 * body. Conflict detection therefore compares the bundle against the *current* body: the
 * file when the row is file-backed, the legacy database copy otherwise. A file that exists
 * but cannot be read is a conflict too (fail closed) unless `--force` rewrites it.
 *
 * `skills:sync --check` never reaches this function — it only validates bundles on disk.
 */
export async function syncSkillBundles(bundles: Bundle[], options: { force?: boolean; reason?: string; resources?: Record<string, SkillResourceFile[]> } = {}) {
  if (options.force && (!options.reason?.trim() || options.reason.length > 200 || /[\r\n\x00]/.test(options.reason))) throw new Error("A bounded reason is required for --force.");
  if (new Set(bundles.map((bundle) => bundle.slug)).size !== bundles.length) throw new Error("Duplicate skill bundle slug.");
  for (const bundle of bundles) {
    const files = options.resources?.[bundle.slug] ?? [];
    if (files.length > MAX_SKILL_RESOURCES) throw new Error(`Too many resource files for ${bundle.slug}.`);
    for (const file of files) {
      if (!isSkillResourceKind(file.kind) || !validateSkillResourcePath(file.relativePath, file.kind)) throw new Error(`Invalid resource path for ${bundle.slug}: ${file.relativePath}`);
      if (Buffer.byteLength(file.contentText) > MAX_SKILL_RESOURCE_BYTES || file.contentSha256 !== createHash("sha256").update(file.contentText).digest("hex")) throw new Error(`Invalid resource payload for ${bundle.slug}: ${file.relativePath}`);
    }
  }
  const { db } = await import("@/platform/db/client");

  // ---- Read & decide (no lock held): catalogue rows, slug backfill candidates, and the
  // current body of every bundle's row, read before any file is touched.
  const rows = await db.select().from(skills).orderBy(skills.id);
  const bySlug = new Map(rows.filter((row) => row.slug).map((row) => [row.slug!, row]));
  const candidates = new Map<string, typeof rows>();
  const conflicts: string[] = [];
  for (const row of rows) {
    if (row.slug) continue;
    const slug = deriveSkillSlug(row.name);
    if (slug) candidates.set(slug, [...(candidates.get(slug) ?? []), row]);
  }
  const assigned = new Map<number, string>();
  for (const [slug, group] of candidates) {
    if (group.length !== 1 || bySlug.has(slug)) { conflicts.push(`Slug collision: ${slug}`); continue; }
    assigned.set(group[0].id, slug);
    bySlug.set(slug, { ...group[0], slug });
  }

  interface Decision {
    bundle: Bundle;
    existing?: (typeof rows)[number];
    mode: "insert" | "update" | "skip";
    /** The managed file must be written with this bundle's SKILL.md text. */
    writeBody: boolean;
    equalValues: boolean;
    resources: SkillResourceFile[];
  }
  const decisions: Decision[] = [];
  let forced = 0;
  for (const bundle of bundles) {
    const existing = bySlug.get(bundle.slug);
    const files = options.resources?.[bundle.slug] ?? [];
    if (!existing) {
      if (candidates.has(bundle.slug) || rows.some((row) => row.name === bundle.slug)) {
        conflicts.push(`Bundle blocked by existing skill: ${bundle.slug}`);
        decisions.push({ bundle, mode: "skip", writeBody: false, equalValues: false, resources: files });
        continue;
      }
      decisions.push({ bundle, mode: "insert", writeBody: true, equalValues: false, resources: files });
      continue;
    }
    let currentBody: string | null;
    if (existing.skillFilePath) {
      // The managed file holds the whole SKILL.md; only its body participates in the
      // bundle comparison (and an envelope-less file counts as unreadable).
      const fileText = await readSkillFile(existing.skillFilePath);
      currentBody = fileText === null ? null : skillBodyOf(fileText);
      if (currentBody === null) {
        conflicts.push(`Skill file unreadable: ${bundle.slug}`);
        if (!options.force) {
          decisions.push({ bundle, existing, mode: "skip", writeBody: false, equalValues: false, resources: files });
          continue;
        }
        forced++;
        decisions.push({ bundle, existing, mode: "update", writeBody: true, equalValues: false, resources: files });
        continue;
      }
    } else {
      currentBody = existing.playbookMarkdown ?? null;
    }
    const equalValues = Boolean(currentBody?.trim())
      && currentBody === bundle.playbookMarkdown
      && existing.category === bundle.metadata.category
      && JSON.stringify(existing.recommendedTools) === JSON.stringify(bundle.metadata.recommendedTools)
      && JSON.stringify(existing.sdlcPhases) === JSON.stringify(bundle.metadata.sdlcPhases)
      && existing.license === bundle.license
      && existing.compatibility === bundle.compatibility
      && existing.allowedTools === bundle.allowedTools
      && existing.metadataJson === JSON.stringify(bundle.metadata.entries)
      && existing.specDescription === bundle.specDescription;
    if (currentBody?.trim() && !equalValues) {
      conflicts.push(`Database playbook differs: ${bundle.slug}`);
      if (!options.force) {
        decisions.push({ bundle, existing, mode: "skip", writeBody: false, equalValues: false, resources: files });
        continue;
      }
      forced++;
    }
    // Attach the managed file when the row has none yet, and rewrite it when the body differs.
    const writeBody = !existing.skillFilePath || currentBody !== bundle.playbookMarkdown;
    decisions.push({ bundle, existing, mode: "update", writeBody, equalValues, resources: files });
  }

  // ---- File phase: every applied bundle lands on disk before any catalogue row changes.
  // A write failure aborts here — rows still hold their previous body/path, so the catalogue
  // never points at a file that was not written.
  for (const decision of decisions) {
    if (decision.mode === "skip" || !decision.writeBody) continue;
    await writeSkillFileAtomic(managedSkillRelPath(decision.bundle.slug), decision.bundle.rawSkillMd);
  }

  // ---- Catalogue transaction: slug backfill, row upserts, resource reconciliation.
  return db.transaction(async (tx) => {
    for (const [rowId, slug] of assigned) await tx.update(skills).set({ slug }).where(eq(skills.id, rowId));
    const reconcileResources = async (skillId: number, files: SkillResourceFile[]): Promise<boolean> => {
      const existingFiles = await tx.select({ relativePath: skillResources.relativePath, contentSha256: skillResources.contentSha256 }).from(skillResources).where(eq(skillResources.skillId, skillId));
      const incoming = new Map(files.map((file) => [file.relativePath, file]));
      const removed = existingFiles.filter((row) => !incoming.has(row.relativePath)).map((row) => row.relativePath);
      const changed = files.filter((file) => {
        const prior = existingFiles.find((row) => row.relativePath === file.relativePath);
        return !prior || prior.contentSha256 !== file.contentSha256;
      });
      if (removed.length) await tx.delete(skillResources).where(and(eq(skillResources.skillId, skillId), inArray(skillResources.relativePath, removed)));
      for (const file of changed) {
        await tx.insert(skillResources).values({
          skillId,
          relativePath: file.relativePath,
          kind: file.kind,
          contentText: file.contentText,
          contentSha256: file.contentSha256,
          byteLength: file.byteLength,
          updatedAt: new Date(),
        }).onConflictDoUpdate({
          target: [skillResources.skillId, skillResources.relativePath],
          set: { kind: file.kind, contentText: file.contentText, contentSha256: file.contentSha256, byteLength: file.byteLength, updatedAt: new Date() },
        });
      }
      return removed.length + changed.length > 0;
    };
    let updated = 0;
    for (const decision of decisions) {
      if (decision.mode === "skip") continue;
      const { bundle, existing, resources: files } = decision;
      // Catalogue metadata only: the body lives in the managed file referenced below, never
      // duplicated in `playbook_markdown`.
      const values = {
        slug: bundle.slug,
        category: bundle.metadata.category,
        playbookMarkdown: null,
        skillFilePath: managedSkillRelPath(bundle.slug),
        recommendedTools: bundle.metadata.recommendedTools,
        sdlcPhases: bundle.metadata.sdlcPhases,
        license: bundle.license,
        compatibility: bundle.compatibility,
        allowedTools: bundle.allowedTools,
        metadataJson: JSON.stringify(bundle.metadata.entries),
        specDescription: bundle.specDescription,
      };
      if (decision.mode === "insert") {
        const [inserted] = await tx.insert(skills).values({ ...values, name: bundle.slug, definition: bundle.description.slice(0, 600), playbookAudience: "staff" }).returning({ id: skills.id });
        await reconcileResources(inserted.id, files);
        updated++;
        continue;
      }
      await tx.update(skills).set({ ...values, playbookAudience: existing!.playbookAudience ?? "staff" }).where(eq(skills.id, existing!.id));
      const resourcesChanged = await reconcileResources(existing!.id, files);
      if (decision.equalValues && !resourcesChanged && !decision.writeBody) continue;
      updated++;
    }
    return { updated, conflicts, forced, ...(forced ? { reason: options.reason } : {}) };
  }, { behavior: "immediate" });
}
