import "server-only";
import { constants } from "node:fs";
import { lstat, mkdir, open, rename, unlink } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { AI_CALL_BLOB_READ_MAX_BYTES, blobRootFromEnv, isBodyRelPath } from "./ai-call-body-format";
import { resolveToolspaceRoot } from "@/features/tooling";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.telemetry.infrastructure.ai-call-bodies");
let cachedRoot: string | null | undefined;
const directories = new Map<string, Promise<void>>();
const within = (target: string, root: string) => target === root || target.startsWith(root.endsWith(path.sep) ? root : `${root}${path.sep}`);
const problem = (error: unknown) => log.error("ai_call_bodies", { detail: `[ai-call-bodies] ${error instanceof Error ? error.name : "Error"}` });

export function resolveBlobRoot(): string | null {
  if (cachedRoot !== undefined) return cachedRoot;
  try {
    const root = blobRootFromEnv();
    const forbidden = [resolveToolspaceRoot(), path.join(process.cwd(), "public"), path.join(process.cwd(), ".git")];
    if (root === path.parse(root).root || forbidden.some((dir) => within(root, path.resolve(dir)))) throw new Error("Unsafe root");
    cachedRoot = root;
  } catch (error) {
    cachedRoot = null;
    problem(error);
  }
  return cachedRoot;
}

/** Reject symlinked ancestors too: O_NOFOLLOW alone protects only the final component. */
async function regularAncestors(dir: string): Promise<void> {
  const parent = path.dirname(dir);
  if (parent !== dir) await regularAncestors(parent);
  const info = await lstat(dir);
  if (info.isSymbolicLink() || !info.isDirectory()) throw new Error("Unsafe directory");
}

function targetFor(relPath: string): string | null {
  if (!isBodyRelPath(relPath)) return null;
  const root = resolveBlobRoot();
  if (!root) return null;
  const target = path.resolve(root, relPath);
  return within(target, root) ? target : null;
}

async function ensureDayDir(dir: string): Promise<void> {
  let pending = directories.get(dir);
  if (!pending) {
    pending = (async () => {
      // Check existing ancestors before recursive mkdir, then check the completed chain.
      let existing = dir;
      for (;;) {
        try { await lstat(existing); break; } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
          existing = path.dirname(existing);
        }
      }
      await regularAncestors(existing);
      await mkdir(dir, { recursive: true });
      await regularAncestors(dir);
    })();
    if (directories.size >= 64) directories.delete(directories.keys().next().value!);
    directories.set(dir, pending);
  }
  try { await pending; } catch (error) { directories.delete(dir); throw error; }
}

export async function writeBodyFile(relPath: string, text: string, signal?: AbortSignal): Promise<boolean> {
  let temp: string | undefined;
  let lock: string | undefined;
  let lockHandle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    if (signal?.aborted) return false;
    const target = targetFor(relPath);
    if (!target) return false;
    const dir = path.dirname(target);
    await ensureDayDir(dir);
    if (signal?.aborted) return false;
    await regularAncestors(dir);
    if (signal?.aborted) return false;
    // Serialize deterministic-path writers so rename never overwrites an existing body.
    const lockPath = `${target}.lock`;
    // Runtime operator data must never be traced into the build output.
    lockHandle = await open(/* turbopackIgnore: true */ lockPath, "wx", 0o600);
    lock = lockPath;
    try {
      const info = await lstat(target);
      return info.isFile() && !info.isSymbolicLink();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    if (signal?.aborted) return false;
    temp = `${target}.${randomUUID()}.tmp`;
    const handle = await open(/* turbopackIgnore: true */ temp, "wx", 0o600);
    try { await handle.writeFile(text, "utf8"); } finally { await handle.close(); }
    await rename(temp, target);
    temp = undefined;
    return true;
  } catch (error) {
    problem(error);
    return false;
  } finally {
    // Only private staging/lock files are removed; never a .dat file.
    try { if (temp) await unlink(temp); } catch { /* best effort */ }
    try { await lockHandle?.close(); } catch { /* best effort */ }
    try { if (lock) await unlink(lock); } catch { /* best effort */ }
  }
}

export async function readBodyFile(relPath: string): Promise<string | null> {
  try {
    const target = targetFor(relPath);
    if (!target) return null;
    await regularAncestors(path.dirname(target));
    const info = await lstat(target);
    if (info.isSymbolicLink() || !info.isFile() || info.size > AI_CALL_BLOB_READ_MAX_BYTES) return null;
    const handle = await open(/* turbopackIgnore: true */ target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const opened = await handle.stat();
      if (!opened.isFile() || opened.size > AI_CALL_BLOB_READ_MAX_BYTES) return null;
      // Bounded even if the file grows after fstat.
      const bytes = Buffer.alloc(opened.size + 1);
      let count = 0;
      while (count < bytes.length) {
        const read = await handle.read(bytes, count, bytes.length - count, null);
        if (!read.bytesRead) break;
        count += read.bytesRead;
      }
      if (count > opened.size || bytes.subarray(0, count).includes(0)) return null;
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, count));
    } finally { await handle.close(); }
  } catch (error) {
    problem(error);
    return null;
  }
}
