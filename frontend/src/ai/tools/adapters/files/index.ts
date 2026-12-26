import "server-only";
import { z } from "zod";
import { defineTool } from "@/ai/tools/define-tool";
import { filesCreate, filesUpdate, filesMove, filesArchive, filesEdit } from "@/ai/tools/adapters/files/writes";
import { FILE_PATH_MAX, parsePath, parseString, parseOptionalInteger, type PathInput } from "@/ai/tools/adapters/files/validation";
import { FILE_RESULT_MAX_BYTES, boundReadResult, type FileReadResult } from "@/ai/tools/adapters/files/read-bounds";
import { FILE_BYTES_MAX, GLOB_PATTERN_MAX, splitLines, parseGlobPattern, globToRegExp, walkEntries, readTextFile } from "@/ai/tools/adapters/files/search";
import {
  assertNotAborted, ensureToolspace, resolveInside, inspectPath, toSafeFsError,
} from "@/ai/tools/adapters/files/operations";
import { constants as fsConstants } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import {
  argumentObject,
  eraseRegisteredTool,
  InvalidToolArgumentError,
  sha256Hex,
  type RegisteredTool,
  type RegisteredToolEntry,
} from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";


// Phase 2 (CR-2A) bounded search / range / surgical-edit limits. Every value is a hard cap
// enforced before any filesystem scan; the orchestrator additionally enforces maxResultBytes.
const READ_RANGE_OFFSET_MAX = 1_000_000;
const READ_RANGE_LIMIT_MAX = 2_000;
const GLOB_LIMIT_MAX = 200;
const GREP_PATTERN_MAX = 200;
const GREP_MAX_MATCHES_MAX = 500;
const MATCH_TEXT_MAX = 200;

interface ListInput extends PathInput {
  depth: number;
  limit: number;
}
interface ReadInput extends PathInput {
  maxBytes: number;
}
interface FileListResult {
  entries: { name: string; isFile: boolean; size: number; modifiedAt: string }[];
  truncated: boolean;
}
interface ReadRangeInput extends PathInput {
  offset: number;
  limit: number;
}
interface GlobInput {
  pattern: string;
  path?: string;
  limit: number;
}
interface GrepInput {
  pattern: string;
  path?: string;
  glob?: string;
  maxMatches: number;
}
interface ReadRangeResult {
  content: string;
  startLine: number;
  endLine: number;
  totalLines: number;
  bytes: number;
  truncated: boolean;
  contentHash: string;
}
interface GlobResult {
  entries: { path: string; size: number; modifiedAt: string }[];
  truncated: boolean;
}
interface GrepResult {
  matches: { path: string; line: number; text: string }[];
  truncated: boolean;
  filesScanned: number;
}
const filesList: RegisteredTool<ListInput, FileListResult> = defineTool({
  name: "files.list",
  version: 1,
  description: "List bounded file and directory metadata below a toolspace directory.",
  capability: "files",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: z.preprocess((value) => argumentObject(value, ["path", "depth", "limit"]), z.strictObject({
    path: z.preprocess((value) => parsePath(value), z.string().min(1).max(FILE_PATH_MAX)),
    depth: z.preprocess((value) => parseOptionalInteger(value, "depth", 1, 1, 3), z.number().int().min(1).max(3).optional()).transform((value) => value ?? 1),
    limit: z.preprocess((value) => parseOptionalInteger(value, "limit", 50, 1, 100), z.number().int().min(1).max(100).optional()).transform((value) => value ?? 50),
  })),

  async execute(args, context) {
    const root = await ensureToolspace(context);
    const inspected = await inspectPath(root, args.path, { directoriesOnly: true });
    const entries: FileListResult["entries"] = [];
    let truncated = false;
    let scannedEntries = 0;
    const scanLimit = 1_000;
    const append = async (directory: string, remainingDepth: number): Promise<void> => {
      assertNotAborted(context);
      const listing = await fs.opendir(directory).catch((error: unknown) => {
        throw toSafeFsError(error, "The directory could not be listed safely.");
      });
      for await (const item of listing) {
        assertNotAborted(context);
        if (scannedEntries >= scanLimit) {
          truncated = true;
          return;
        }
        scannedEntries += 1;
        const name = item.name;
        if (name.toLowerCase() === ".trash" || name.toLowerCase().startsWith(".tooling-")) continue;
        const candidate = path.join(directory, name);
        let stat: Awaited<ReturnType<typeof fs.lstat>>;
        try {
          stat = await fs.lstat(candidate);
        } catch {
          continue;
        }
        if (stat.isSymbolicLink() || (!stat.isFile() && !stat.isDirectory())) continue;
        entries.push({
          name: path.relative(root, candidate).split(path.sep).join("/"),
          isFile: stat.isFile(),
          size: stat.size,
          modifiedAt: stat.mtime.toISOString(),
        });
        if (entries.length > args.limit) {
          entries.pop();
          truncated = true;
          return;
        }
        if (stat.isDirectory() && remainingDepth > 1) {
          await append(candidate, remainingDepth - 1);
          if (truncated) return;
        }
      }
    };
    await append(inspected.target, args.depth);
    entries.sort((left, right) => left.name.localeCompare(right.name, "en"));
    return { entries, truncated };
  },
});

const filesRead: RegisteredTool<ReadInput, FileReadResult> = defineTool({
  name: "files.read",
  version: 1,
  description: "Read a bounded UTF-8 text file from the configured toolspace.",
  capability: "files",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: z.preprocess((value) => argumentObject(value, ["path", "maxBytes"]), z.strictObject({
    path: z.preprocess((value) => parsePath(value), z.string().min(1).max(FILE_PATH_MAX)),
    maxBytes: z.preprocess((value) => parseOptionalInteger(value, "maxBytes", FILE_BYTES_MAX - 256, 1, FILE_BYTES_MAX), z.number().int().min(1).max(FILE_BYTES_MAX).optional()).transform((value) => value ?? FILE_BYTES_MAX - 256),
  })),

  async execute(args, context) {
    const root = await ensureToolspace(context);
    const { target } = await inspectPath(root, args.path, { filesOnly: true });
    const handle = await fs.open(target, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0)).catch((error: unknown) => {
      throw toSafeFsError(error, "The file could not be opened safely.");
    });
    try {
      const stat = await handle.stat();
      if (!stat.isFile()) throw new ToolExecutionError("denied", "Special files are not allowed in toolspace.");
      const buffer = Buffer.alloc(Math.min(stat.size, args.maxBytes + 1));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      assertNotAborted(context);
      const read = buffer.subarray(0, Math.min(bytesRead, args.maxBytes));
      if (read.includes(0)) throw new ToolExecutionError("validation", "Binary file — use list to inspect.");
      let content: string;
      try {
        const decoder = new TextDecoder("utf-8", { fatal: true });
        content = decoder.decode(read, { stream: stat.size > args.maxBytes || bytesRead > args.maxBytes });
      } catch {
        throw new ToolExecutionError("validation", "The file is not valid UTF-8 text.");
      }
      return boundReadResult(content, stat.size);
    } finally {
      await handle.close().catch(() => undefined);
    }
  },
});

const filesReadRange: RegisteredTool<ReadRangeInput, ReadRangeResult> = defineTool({
  name: "files.read_range",
  version: 1,
  description: "Read a bounded 1-based line range from one UTF-8 toolspace file.",
  capability: "files",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: z.preprocess((value) => argumentObject(value, ["path", "offset", "limit"]), z.strictObject({
    path: z.preprocess((value) => parsePath(value), z.string().min(1).max(FILE_PATH_MAX)),
    offset: z.preprocess((value) => parseOptionalInteger(value, "offset", 1, 1, READ_RANGE_OFFSET_MAX), z.number().int().min(1).max(READ_RANGE_OFFSET_MAX).optional()).transform((value) => value ?? 1),
    limit: z.preprocess((value) => parseOptionalInteger(value, "limit", 200, 1, READ_RANGE_LIMIT_MAX), z.number().int().min(1).max(READ_RANGE_LIMIT_MAX).optional()).transform((value) => value ?? 200),
  })),

  async execute(args, context) {
    const root = await ensureToolspace(context);
    const { text } = await readTextFile(root, args.path);
    const lines = splitLines(text);
    const totalLines = lines.length;
    const startIndex = args.offset - 1;
    const endIndex = Math.min(startIndex + args.limit, totalLines);
    const slice = startIndex < totalLines ? lines.slice(startIndex, endIndex) : [];
    const content = slice.join("\n");
    const bytes = Buffer.byteLength(content, "utf8");
    return {
      content,
      startLine: args.offset,
      endLine: startIndex < totalLines ? endIndex : totalLines,
      totalLines,
      bytes,
      truncated: endIndex < totalLines,
      contentHash: sha256Hex(text),
    };
  },
});

const filesGlob: RegisteredTool<GlobInput, GlobResult> = defineTool({
  name: "files.glob",
  version: 1,
  description: "Find toolspace files and directories matching a bounded glob pattern.",
  capability: "files",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: z.preprocess((value) => argumentObject(value, ["pattern", "path", "limit"]), z.strictObject({
    pattern: z.preprocess((value) => parseGlobPattern(value, "pattern"), z.string().min(1).max(GLOB_PATTERN_MAX)),
    path: z.preprocess((value) => value === undefined ? undefined : parsePath(value), z.string().min(1).max(FILE_PATH_MAX).optional()),
    limit: z.preprocess((value) => parseOptionalInteger(value, "limit", 100, 1, GLOB_LIMIT_MAX), z.number().int().min(1).max(GLOB_LIMIT_MAX).optional()).transform((value) => value ?? 100),
  })),

  async execute(args, context) {
    const root = await ensureToolspace(context);
    let base = "";
    if (args.path !== undefined) {
      await inspectPath(root, args.path, { directoriesOnly: true });
      base = args.path;
    }
    const matcher = globToRegExp(args.pattern);
    const { entries, truncated: walkTruncated } = await walkEntries(root, base, context);
    const matched: GlobResult["entries"] = [];
    let truncated = walkTruncated;
    for (const entry of entries) {
      const relativeToBase = base ? entry.path.slice(base.length + 1) : entry.path;
      if (!matcher.test(relativeToBase)) continue;
      if (matched.length >= args.limit) {
        truncated = true;
        break;
      }
      matched.push({ path: entry.path, size: entry.size, modifiedAt: entry.modifiedAt });
    }
    matched.sort((left, right) => left.path.localeCompare(right.path, "en"));
    return { entries: matched, truncated };
  },
});

const filesGrep: RegisteredTool<GrepInput, GrepResult> = defineTool({
  name: "files.grep",
  version: 1,
  description: "Search toolspace file contents for a literal string, bounded and in-process.",
  capability: "files",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: z.preprocess((value) => argumentObject(value, ["pattern", "path", "glob", "maxMatches"]), z.strictObject({
    pattern: z.preprocess((value) => {
      const pattern = parseString(value, "pattern", GREP_PATTERN_MAX);
      if (pattern.length < 1) throw new InvalidToolArgumentError("pattern must not be empty");
      return pattern;
    }, z.string().min(1).max(GREP_PATTERN_MAX)),
    path: z.preprocess((value) => value === undefined ? undefined : parsePath(value), z.string().min(1).max(FILE_PATH_MAX).optional()),
    glob: z.preprocess((value) => value === undefined ? undefined : parseGlobPattern(value, "glob"), z.string().min(1).max(GLOB_PATTERN_MAX).optional()),
    maxMatches: z.preprocess((value) => parseOptionalInteger(value, "maxMatches", 100, 1, GREP_MAX_MATCHES_MAX), z.number().int().min(1).max(GREP_MAX_MATCHES_MAX).optional()).transform((value) => value ?? 100),
  })),

  async execute(args, context) {
    const root = await ensureToolspace(context);
    let base = "";
    let singleFile: string | null = null;
    if (args.path !== undefined) {
      const inspected = await inspectPath(root, args.path);
      if (inspected.stat?.isFile()) {
        singleFile = args.path;
      } else if (inspected.stat?.isDirectory()) {
        base = args.path;
      } else {
        throw new ToolExecutionError("validation", "The requested path is not a file or directory.");
      }
    }
    const globMatcher = args.glob !== undefined ? globToRegExp(args.glob) : null;
    const matches: GrepResult["matches"] = [];
    let truncated = false;
    let filesScanned = 0;
    const scanFile = async (relativePath: string): Promise<void> => {
      if (truncated) return;
      assertNotAborted(context);
      let text: string;
      try {
        ({ text } = await readTextFile(root, relativePath));
      } catch {
        // Binary, oversized or unreadable files are skipped, never fatal to the search.
        filesScanned += 1;
        return;
      }
      filesScanned += 1;
      const lines = splitLines(text);
      for (let index = 0; index < lines.length; index += 1) {
        if (lines[index].includes(args.pattern)) {
          if (matches.length >= args.maxMatches) {
            truncated = true;
            return;
          }
          matches.push({
            path: relativePath,
            line: index + 1,
            text: Array.from(lines[index]).slice(0, MATCH_TEXT_MAX).join(""),
          });
        }
      }
    };
    if (singleFile !== null) {
      await scanFile(singleFile);
    } else {
      const { entries, truncated: walkTruncated } = await walkEntries(root, base, context);
      truncated = walkTruncated;
      for (const entry of entries) {
        if (!entry.isFile) continue;
        if (globMatcher) {
          const relativeToBase = base ? entry.path.slice(base.length + 1) : entry.path;
          if (!globMatcher.test(relativeToBase)) continue;
        }
        await scanFile(entry.path);
        if (truncated) break;
      }
    }
    matches.sort((left, right) => left.path.localeCompare(right.path, "en") || left.line - right.line);
    return { matches, truncated, filesScanned };
  },
});

export const FILE_TOOLS: RegisteredToolEntry[] = [
  eraseRegisteredTool(filesList),
  eraseRegisteredTool(filesRead),
  eraseRegisteredTool(filesCreate),
  eraseRegisteredTool(filesUpdate),
  eraseRegisteredTool(filesMove),
  eraseRegisteredTool(filesArchive),
  eraseRegisteredTool(filesReadRange),
  eraseRegisteredTool(filesGlob),
  eraseRegisteredTool(filesGrep),
  eraseRegisteredTool(filesEdit),
];

/**
 * Pure path/confinement helpers shared with the Phase 2 virtual filesystem (CR-2B). Exporting
 * them does not change any registered tool; the `/toolspace/` mount reuses this exact logic so
 * there is a single confinement implementation.
 */
export {
  FILE_BYTES_MAX,
  FILE_PATH_MAX,
  FILE_RESULT_MAX_BYTES,
  ensureToolspace,
  inspectPath,
  parsePath,
  resolveInside,
};
