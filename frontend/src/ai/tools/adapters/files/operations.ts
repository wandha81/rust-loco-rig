import "server-only";
import * as fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { sha256Hex, type ToolExecutionContext } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { resolveToolspaceRoot } from "@/features/tooling";
import { toolCapabilityFlagEnabled } from "@/platform/config/tool-flags";

export function assertNotAborted(context: ToolExecutionContext): void {
  if (context.signal?.aborted) throw new ToolExecutionError("timeout", "The tool exceeded its execution time limit.");
}

export async function ensureToolspace(context: ToolExecutionContext): Promise<string> {
  if (!toolCapabilityFlagEnabled("files")) {
    throw new ToolExecutionError("denied", "File capability disabled.");
  }
  const configuredRoot = resolveToolspaceRoot();
  const contextRoot = path.resolve(context.toolRoot || configuredRoot);
  if (contextRoot !== configuredRoot) throw new ToolExecutionError("denied", "Toolspace root is not server-configured.");
  try {
    const rootStat = await fs.lstat(configuredRoot);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new Error("not a directory");
  } catch {
    throw new ToolExecutionError("denied", "File capability disabled — toolspace root not configured.");
  }
  return configuredRoot;
}

export function resolveInside(root: string, relativePath: string): string {
  const resolved = path.resolve(root, ...relativePath.split("/"));
  if (resolved === root || !resolved.startsWith(`${root}${path.sep}`)) {
    throw new ToolExecutionError("denied", "Path escapes toolspace.");
  }
  return resolved;
}

interface InspectedPath {
  target: string;
  stat: Awaited<ReturnType<typeof fs.lstat>> | null;
}

export async function inspectPath(
  root: string,
  relativePath: string,
  options: { allowMissingFinal?: boolean; directoriesOnly?: boolean; filesOnly?: boolean } = {},
): Promise<InspectedPath> {
  const target = resolveInside(root, relativePath);
  const segments = relativePath.split("/");
  let current = root;
  let finalStat: Awaited<ReturnType<typeof fs.lstat>> | null = null;
  for (let index = 0; index < segments.length; index += 1) {
    current = path.join(current, segments[index]);
    let stat: Awaited<ReturnType<typeof fs.lstat>>;
    try {
      stat = await fs.lstat(current);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT" && options.allowMissingFinal && index === segments.length - 1) {
        return { target, stat: null };
      }
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw new ToolExecutionError("not_found", "No file or directory exists at that path.");
      }
      throw new ToolExecutionError("denied", "The toolspace path could not be inspected safely.");
    }
    if (stat.isSymbolicLink()) throw new ToolExecutionError("denied", "Symlinks are not allowed in toolspace paths.");
    const isLast = index === segments.length - 1;
    if (!isLast && !stat.isDirectory()) {
      throw new ToolExecutionError("validation", "A parent path component is not a directory.");
    }
    if (isLast) {
      if (!stat.isFile() && !stat.isDirectory()) {
        throw new ToolExecutionError("denied", "Special files are not allowed in toolspace.");
      }
      if (options.directoriesOnly && !stat.isDirectory()) {
        throw new ToolExecutionError("validation", "The requested path is not a directory.");
      }
      if (options.filesOnly && !stat.isFile()) {
        throw new ToolExecutionError("validation", "The requested path is not a regular file.");
      }
      finalStat = stat;
    }
  }
  return { target, stat: finalStat };
}

/**
 * Ensure the file's parent directory exists, creating missing segments one at a time beneath
 * `TOOLSPACE_ROOT`.
 *
 * Every existing segment is `lstat`-checked and must be a real directory: a symlink or a file
 * in the chain is refused, so a created path can never escape the toolspace. Only the parents
 * are created; the final component is left to the caller (`files.create` writes the file).
 */
export async function ensureParentDirectory(
  root: string,
  relativePath: string,
  context: ToolExecutionContext,
): Promise<{ target: string; parent: string }> {
  const target = resolveInside(root, relativePath);
  const parent = path.dirname(target);
  if (parent === root) return { target, parent };
  const parentRelative = path.relative(root, parent).split(path.sep).join("/");
  let current = root;
  for (const segment of parentRelative.split("/")) {
    assertNotAborted(context);
    current = path.join(current, segment);
    let stat: Awaited<ReturnType<typeof fs.lstat>> | null = null;
    try {
      stat = await fs.lstat(current);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw new ToolExecutionError("denied", "The toolspace path could not be inspected safely.");
      }
    }
    if (!stat) {
      try {
        await fs.mkdir(current, { mode: 0o700 });
      } catch (error) {
        // A concurrent creator may have won; the lstat below validates the result either way.
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
          throw toSafeFsError(error, "The parent directory could not be created.");
        }
      }
      stat = await fs.lstat(current).catch(() => null);
    }
    if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new ToolExecutionError("denied", "A parent path component is not a safe directory.");
    }
  }
  return { target, parent };
}

export async function checkParentDirectory(root: string, relativePath: string): Promise<{ target: string; parent: string }> {
  const target = resolveInside(root, relativePath);
  const parent = path.dirname(target);
  const parentRelative = path.relative(root, parent).split(path.sep).join("/");
  if (parentRelative) {
    const inspected = await inspectPath(root, parentRelative, { directoriesOnly: true });
    if (!inspected.stat?.isDirectory()) throw new ToolExecutionError("validation", "The parent directory does not exist.");
  } else {
    const stat = await fs.lstat(root);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new ToolExecutionError("denied", "Toolspace root is not a safe directory.");
  }
  return { target, parent };
}

export function toSafeFsError(error: unknown, fallback: string): ToolExecutionError {
  if (error instanceof ToolExecutionError) return error;
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (code === "EEXIST") return new ToolExecutionError("conflict", fallback);
  if (code === "ENOENT" || code === "ENOTDIR") return new ToolExecutionError("not_found", "No file or directory exists at that path.");
  if (code === "EACCES" || code === "EPERM" || code === "EROFS") return new ToolExecutionError("denied", "Toolspace is not writable for this operation.");
  return new ToolExecutionError("internal", "The file operation could not complete safely.");
}

export async function ensureInternalDirectory(root: string, name: string): Promise<string> {
  const directory = path.join(root, name);
  try {
    await fs.mkdir(directory, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw toSafeFsError(error, "Internal toolspace path already exists.");
  }
  const stat = await fs.lstat(directory).catch(() => null);
  if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new ToolExecutionError("denied", "Internal toolspace path is not a safe directory.");
  }
  return directory;
}

export async function withPathLocks<T>(root: string, relativePaths: string[], operation: () => Promise<T>): Promise<T> {
  const lockDirectory = await ensureInternalDirectory(root, ".tooling-locks");
  const lockNames = [...new Set(relativePaths.map((value) => `${sha256Hex(value).slice(0, 40)}.lock`))].sort();
  const held: { path: string; handle: Awaited<ReturnType<typeof fs.open>> }[] = [];
  try {
    for (const name of lockNames) {
      const lockPath = path.join(lockDirectory, name);
      try {
        const handle = await fs.open(lockPath, "wx", 0o600);
        held.push({ path: lockPath, handle });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") {
          throw new ToolExecutionError("conflict", "Another file operation is in progress.");
        }
        throw toSafeFsError(error, "Another file operation is in progress.");
      }
    }
    return await operation();
  } finally {
    for (const lock of held.reverse()) {
      await lock.handle.close().catch(() => undefined);
      await fs.unlink(lock.path).catch(() => undefined);
    }
  }
}

async function writeTemporary(parent: string, contents: Buffer, context: ToolExecutionContext): Promise<string> {
  assertNotAborted(context);
  const temporary = path.join(parent, `.tooling-tmp-${randomUUID()}`);
  let handle: Awaited<ReturnType<typeof fs.open>> | null = null;
  try {
    handle = await fs.open(temporary, "wx", 0o600);
    await handle.writeFile(contents, { signal: context.signal });
    await handle.sync();
    await handle.close();
    handle = null;
    assertNotAborted(context);
    return temporary;
  } catch (error) {
    if (handle) await handle.close().catch(() => undefined);
    await fs.unlink(temporary).catch(() => undefined);
    throw toSafeFsError(error, "The file could not be created safely.");
  }
}

export async function atomicCreate(target: string, parent: string, contents: Buffer, context: ToolExecutionContext): Promise<void> {
  const temporary = await writeTemporary(parent, contents, context);
  try {
    assertNotAborted(context);
    await fs.link(temporary, target);
  } catch (error) {
    throw toSafeFsError(error, "File already exists at that path.");
  } finally {
    await fs.unlink(temporary).catch(() => undefined);
  }
}

export async function atomicReplace(root: string, relativePath: string, target: string, parent: string, contents: Buffer, context: ToolExecutionContext): Promise<void> {
  const temporary = await writeTemporary(parent, contents, context);
  try {
    assertNotAborted(context);
    await inspectPath(root, relativePath, { filesOnly: true });
    await fs.rename(temporary, target);
  } catch (error) {
    throw toSafeFsError(error, "The file could not be updated safely.");
  } finally {
    await fs.unlink(temporary).catch(() => undefined);
  }
}
