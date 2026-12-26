import "server-only";
import * as fs from "node:fs/promises";
import path from "node:path";
import { sdlcVfsStorageDir } from "@/platform/config/vfs";

/**
 * On-disk storage for versioned SDLC VFS artifacts (disk-only content design).
 *
 * Content lives in real files under `<root>/<project_code>/<phase>/<path>` — the same
 * directory shape the VFS exposes (`code/phase/v0001/tool/file.md`) — while the
 * `sdlc_artifacts` row keeps the metadata: path, version, sha256, byte length, audience,
 * author, thread and a `storage_path` reference back to the file. Reads go through
 * `readArtifactContent`, which serves legacy rows (written before disk storage, or when a
 * write fell back) from the row's own content column.
 *
 * The root defaults to `data/vfs` (gitignored, the repo's private-data convention) and can
 * be overridden with `SDLC_VFS_STORAGE_DIR` for tests and deployments.
 */

/** Absolute storage root. */
export function artifactStorageRoot(): string {
  return sdlcVfsStorageDir() || path.join(process.cwd(), "data", "vfs");
}

/** Reject traversal segments so a hostile path can never escape the storage root. */
function safeRelative(code: string, phase: string, relativePath: string): string | null {
  const segments = [code, phase, ...relativePath.split("/")];
  if (!segments.every((part) => part && part !== "." && part !== ".." && !part.includes("\\") && !part.includes("\0"))) {
    return null;
  }
  const relative = segments.join("/");
  // Belt and braces: the joined path must stay inside the root after normalization.
  const root = artifactStorageRoot();
  const full = path.resolve(root, relative);
  return full === root || full.startsWith(root + path.sep) ? relative : null;
}

/**
 * Persist artifact content at `<root>/<code>/<phase>/<relativePath>`.
 * Returns the root-relative `storage_path` reference, or null when the write could not be
 * made safely (callers then keep the content in the row, the legacy behaviour).
 */
export async function storeArtifactFile(
  code: string,
  phase: string,
  relativePath: string,
  content: string,
): Promise<string | null> {
  const relative = safeRelative(code, phase, relativePath);
  if (!relative) return null;
  try {
    const full = path.join(artifactStorageRoot(), relative);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content, "utf8");
    return relative;
  } catch {
    return null;
  }
}

/**
 * Serve an artifact row's content: from disk via `storage_path` when present, otherwise
 * from the row itself (legacy rows and disk-miss fallback).
 */
export async function readArtifactContent(
  row: { storagePath?: string | null; content?: string | null },
): Promise<string> {
  if (!row.storagePath) return row.content ?? "";
  try {
    return await fs.readFile(path.join(artifactStorageRoot(), row.storagePath), "utf8");
  } catch {
    return row.content ?? "";
  }
}
