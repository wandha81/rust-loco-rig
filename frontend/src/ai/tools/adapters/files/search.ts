import "server-only";
import { constants as fsConstants } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { InvalidToolArgumentError, type ToolExecutionContext } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { assertNotAborted, inspectPath, toSafeFsError } from "./operations";

export const FILE_BYTES_MAX = 50_000;
export const GLOB_PATTERN_MAX = 200;
const SEARCH_SCAN_MAX = 5_000;
const SEARCH_DEPTH_MAX = 8;

/** Split text into lines; a trailing newline terminates the last line rather than adding one. */
export function splitLines(content: string): string[] {
  if (content === "") return [];
  const lines = content.split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/**
 * Validate a glob pattern. Only `*`, `**` and `?` are wildcards; every other character is a
 * literal. Character classes, braces, negation and backslashes are rejected so a pattern can
 * never widen into a regex or escape the toolspace.
 */
export function parseGlobPattern(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length < 1 || value.length > GLOB_PATTERN_MAX) {
    throw new InvalidToolArgumentError(`${field} must be 1–${GLOB_PATTERN_MAX} characters`);
  }
  if (value.startsWith("/") || value.includes("\\") || value.includes("//")) {
    throw new InvalidToolArgumentError(`${field} must be a relative glob pattern`);
  }
  if (!/^[A-Za-z0-9._\-*?/]+$/.test(value)) {
    throw new InvalidToolArgumentError(`${field} contains an unsupported character`);
  }
  if (value.split("/").some((segment) => segment === "." || segment === "..")) {
    throw new InvalidToolArgumentError(`${field} must not contain . or .. segments`);
  }
  return value;
}

/** Convert a validated glob to an anchored RegExp. `**` crosses `/`; `*` and `?` do not. */
export function globToRegExp(pattern: string): RegExp {
  let source = "^";
  let index = 0;
  while (index < pattern.length) {
    const character = pattern[index];
    if (character === "*") {
      if (pattern[index + 1] === "*") {
        if (pattern[index + 2] === "/") {
          source += "(?:.*/)?";
          index += 3;
        } else {
          source += ".*";
          index += 2;
        }
      } else {
        source += "[^/]*";
        index += 1;
      }
    } else if (character === "?") {
      source += "[^/]";
      index += 1;
    } else if ("/+|()^${}.[]\\".includes(character)) {
      source += `\\${character}`;
      index += 1;
    } else {
      source += character;
      index += 1;
    }
  }
  source += "$";
  return new RegExp(source);
}

interface WalkedEntry {
  /** Path relative to the toolspace root, POSIX separators. */
  path: string;
  isFile: boolean;
  size: number;
  modifiedAt: string;
}

/**
 * Walk the toolspace under `base` (a root-relative directory, "" for the root) collecting
 * non-symlink, non-special entries. Reserved locations (`.git`, `.trash`, `.tooling-*`) are
 * never descended into or returned. Stops at `SEARCH_SCAN_MAX` entries and reports truncation.
 */
export async function walkEntries(
  root: string,
  base: string,
  context: ToolExecutionContext,
): Promise<{ entries: WalkedEntry[]; truncated: boolean }> {
  const entries: WalkedEntry[] = [];
  let truncated = false;
  const walk = async (directory: string, depth: number): Promise<void> => {
    if (truncated) return;
    assertNotAborted(context);
    const absolute = directory ? path.join(root, ...directory.split("/")) : root;
    let listing: Awaited<ReturnType<typeof fs.opendir>>;
    try {
      listing = await fs.opendir(absolute);
    } catch {
      return;
    }
    for await (const item of listing) {
      if (truncated) return;
      assertNotAborted(context);
      const name = item.name;
      const lower = name.toLowerCase();
      if (lower === ".git" || lower === ".trash" || lower.startsWith(".tooling-")) continue;
      const relative = directory ? `${directory}/${name}` : name;
      const candidate = path.join(root, ...relative.split("/"));
      let stat: Awaited<ReturnType<typeof fs.lstat>>;
      try {
        stat = await fs.lstat(candidate);
      } catch {
        continue;
      }
      if (stat.isSymbolicLink() || (!stat.isFile() && !stat.isDirectory())) continue;
      if (entries.length >= SEARCH_SCAN_MAX) {
        truncated = true;
        return;
      }
      entries.push({
        path: relative,
        isFile: stat.isFile(),
        size: stat.size,
        modifiedAt: stat.mtime.toISOString(),
      });
      if (stat.isDirectory() && depth < SEARCH_DEPTH_MAX) {
        await walk(relative, depth + 1);
      }
    }
  };
  await walk(base, 1);
  return { entries, truncated };
}

/** Read one regular file as UTF-8 text, enforcing the shared byte cap and binary rejection. */
export async function readTextFile(root: string, relativePath: string): Promise<{ text: string; bytes: number }> {
  const { target } = await inspectPath(root, relativePath, { filesOnly: true });
  const handle = await fs.open(target, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0)).catch((error: unknown) => {
    throw toSafeFsError(error, "The file could not be opened safely.");
  });
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new ToolExecutionError("denied", "Special files are not allowed in toolspace.");
    if (stat.size > FILE_BYTES_MAX) {
      throw new ToolExecutionError("validation", `File exceeds the ${FILE_BYTES_MAX}-byte operation limit.`);
    }
    const buffer = await handle.readFile();
    if (buffer.includes(0)) throw new ToolExecutionError("validation", "Binary file — use list to inspect.");
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch {
      throw new ToolExecutionError("validation", "The file is not valid UTF-8 text.");
    }
    return { text, bytes: buffer.byteLength };
  } finally {
    await handle.close().catch(() => undefined);
  }
}

/** Count non-overlapping occurrences of a non-empty needle. */
export function countOccurrences(haystack: string, needle: string): number {
  if (needle === "") return 0;
  return haystack.split(needle).length - 1;
}
