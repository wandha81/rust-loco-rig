import "server-only";
import path from "node:path";
import { constants as fsConstants } from "node:fs";
import { lstat, mkdir, open, realpath, rename, unlink } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { isSkillSlug, MAX_SKILL_FILE_BYTES } from "../domain/skill";
import { envValue } from "@/platform/config/env";

/**
 * Managed storage for skill `SKILL.md` files.
 *
 * Root: `SKILLS_ROOT` (documented in `.env.example`), default `<cwd>/data/skills` — the
 * git-ignored runtime data directory this deployment already uses for durable blobs; Docker
 * mounts it on the `/data` volume next to the SQLite file. The `skills` table stores only a
 * relative reference (`<slug>/SKILL.md`) that always resolves beneath that root.
 *
 * Confinement rules, all fail-closed:
 *  - the only accepted reference shape is `<valid-agent-skills-slug>/SKILL.md`, so a stored
 *    path can never carry `..`, separators, absolute prefixes or display text;
 *  - reads open with `O_NOFOLLOW` after a `realpath` containment check on the parent, so a
 *    symlinked directory (or file) cannot escape the root;
 *  - writes go to a same-directory temp file, fsync, then `rename` — never through a
 *    symlinked slot — and refuse anything that resolves into the repository's authored
 *    `.agents/skills` bundles, which are owned by `skills:sync`, not by runtime uploads;
 *  - deletes unlink exactly one managed slot file (the link itself, never its target) and
 *    refuse directories, out-of-root paths and repository-owned paths.
 */

/** The durable skills root, resolved but not created. */
export function skillsRoot(): string {
  return path.resolve(envValue("SKILLS_ROOT") || path.join(process.cwd(), "data", "skills"));
}

/** The repository's authored skill bundles — never written, replaced or deleted from here. */
function repositorySkillsRoot(): string {
  return path.resolve(process.cwd(), ".agents", "skills");
}

/** The managed relative reference for one skill: derived from the canonical slug only. */
export function managedSkillRelPath(slug: string): string {
  if (!isSkillSlug(slug)) throw new Error("Invalid skill slug.");
  return `${slug}/SKILL.md`;
}

const MANAGED_REL_PATH = /^([a-z0-9]+(?:-[a-z0-9]+)*)\/SKILL\.md$/;

/** Shape check for a stored reference: `<slug>/SKILL.md`, nothing else. */
export function isManagedSkillRelPath(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 80 || value.includes("\0") || value.includes("\\")) return false;
  const match = MANAGED_REL_PATH.exec(value);
  return Boolean(match && isSkillSlug(match[1]));
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function isRepositoryOwned(target: string): boolean {
  return isInside(repositorySkillsRoot(), target);
}

/**
 * Resolve a managed reference to an absolute path for reading, or null when anything about
 * it is untrustworthy: wrong shape, outside the root, repository-owned, missing root, or a
 * symlinked parent directory that leaves the root after `realpath`.
 */
async function resolveForRead(relPath: string): Promise<string | null> {
  if (!isManagedSkillRelPath(relPath)) return null;
  const root = skillsRoot();
  const abs = path.resolve(root, relPath);
  if (!isInside(root, abs) || isRepositoryOwned(abs)) return null;
  let rootReal: string;
  try {
    rootReal = await realpath(root);
  } catch {
    return null; // No skills root yet → no managed files.
  }
  if (isRepositoryOwned(rootReal)) return null;
  let dirReal: string;
  try {
    dirReal = await realpath(path.dirname(abs));
  } catch {
    return null;
  }
  if (!isInside(rootReal, dirReal) || isRepositoryOwned(dirReal)) return null;
  return abs;
}

/**
 * Read one managed SKILL.md as strict UTF-8. Returns null on every failure — malformed
 * reference, escape attempt, missing file, symlink, oversized or undecodable content — so
 * callers fail closed instead of falling back to a stale body.
 */
export async function readSkillFile(relPath: unknown): Promise<string | null> {
  const abs = await resolveForRead(typeof relPath === "string" ? relPath : "");
  if (!abs) return null;
  let handle;
  try {
    handle = await open(abs, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK);
  } catch {
    return null;
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_SKILL_FILE_BYTES) return null;
    const data = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await handle.read(data, offset, data.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== data.length) return null;
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(data);
    } catch {
      return null;
    }
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  } finally {
    await handle.close().catch(() => {});
  }
}

/**
 * Atomically write one managed SKILL.md: same-directory temp file → fsync → rename.
 * Throws on any confinement violation, repository-owned target, occupied symlink/directory
 * slot or I/O failure; the temp file is always cleaned up.
 */
export async function writeSkillFileAtomic(relPath: string, content: unknown): Promise<void> {
  if (!isManagedSkillRelPath(relPath)) throw new Error("Invalid skill file path.");
  if (typeof content !== "string" || !content.trim()) throw new Error("Skill file content must be non-empty text.");
  if (Buffer.byteLength(content, "utf8") > MAX_SKILL_FILE_BYTES) throw new Error(`Skill file must be ${MAX_SKILL_FILE_BYTES} bytes or smaller.`);
  if (content.includes("\0")) throw new Error("Skill file must not contain NUL bytes.");
  const root = skillsRoot();
  const abs = path.resolve(root, relPath);
  if (!isInside(root, abs) || isRepositoryOwned(abs)) throw new Error("Skill file path escapes the skills root.");
  await mkdir(root, { recursive: true });
  await mkdir(path.dirname(abs), { recursive: true });
  const rootReal = await realpath(root);
  const dirReal = await realpath(path.dirname(abs));
  if (!isInside(rootReal, dirReal) || isRepositoryOwned(dirReal) || isRepositoryOwned(rootReal)) {
    throw new Error("Skill file path escapes the skills root.");
  }
  const existing = await lstat(abs).catch(() => null);
  if (existing && (existing.isSymbolicLink() || existing.isDirectory())) {
    throw new Error("Skill file slot is not a regular file.");
  }
  const tmp = path.join(path.dirname(abs), `.${path.basename(abs)}.${randomBytes(6).toString("hex")}.tmp`);
  const handle = await open(tmp, "wx", 0o644);
  try {
    await handle.writeFile(content, { encoding: "utf8" });
    await handle.sync();
  } catch (error) {
    await handle.close().catch(() => {});
    await unlink(tmp).catch(() => {});
    throw error;
  }
  await handle.close();
  try {
    await rename(tmp, abs);
  } catch (error) {
    await unlink(tmp).catch(() => {});
    throw error;
  }
}

/**
 * Remove one managed SKILL.md slot. Returns false — never throws — for any refusal:
 * malformed reference, out-of-root or repository-owned target, or a directory occupying the
 * slot. An absent root, directory or file counts as success (deleting is idempotent). A
 * symlink occupying the slot is unlinked as a link; its target is never touched.
 */
export async function deleteSkillFile(relPath: unknown): Promise<boolean> {
  if (!isManagedSkillRelPath(relPath)) return false;
  const root = skillsRoot();
  const abs = path.resolve(root, relPath);
  if (!isInside(root, abs) || isRepositoryOwned(abs)) return false;
  let rootReal: string;
  try {
    rootReal = await realpath(root);
  } catch {
    return true; // No skills root → nothing was ever stored.
  }
  if (isRepositoryOwned(rootReal)) return false;
  let dirReal: string;
  try {
    dirReal = await realpath(path.dirname(abs));
  } catch {
    return true; // No slot directory → nothing stored.
  }
  if (!isInside(rootReal, dirReal) || isRepositoryOwned(dirReal)) return false;
  let stat;
  try {
    stat = await lstat(abs);
  } catch {
    return true; // Already absent.
  }
  if (stat.isDirectory()) return false;
  try {
    await unlink(abs);
    return true;
  } catch {
    return false;
  }
}

/**
 * The playbook body for one catalogue row. When `skillFilePath` is set the managed file is
 * the source of truth and there is no database fallback — a failed read yields null (the
 * skill serves no body) rather than a possibly stale copy. Rows without a path keep the
 * legacy in-database body until the storage backfill moves it to a file.
 */
export async function loadSkillBody(row: {
  skillFilePath?: string | null;
  playbookMarkdown?: string | null;
}): Promise<string | null> {
  if (row.skillFilePath) return readSkillFile(row.skillFilePath);
  const body = row.playbookMarkdown;
  return typeof body === "string" && body.trim() && body.length <= 32000 ? body : null;
}
