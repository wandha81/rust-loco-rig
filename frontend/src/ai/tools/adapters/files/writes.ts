import "server-only";
import { z } from "zod";
import * as fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { defineTool } from "@/ai/tools/define-tool";
import { argumentObject, InvalidToolArgumentError, sha256Hex, type RegisteredTool } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { FILE_BYTES_MAX, readTextFile, countOccurrences } from "./search";
import { FILE_PATH_MAX, parsePath, parseString, type PathInput } from "./validation";
import { assertNotAborted, ensureToolspace, inspectPath, ensureParentDirectory, checkParentDirectory, toSafeFsError, ensureInternalDirectory, withPathLocks, atomicCreate, atomicReplace } from "./operations";

const EDIT_TEXT_MAX = 50_000;

interface WriteInput extends PathInput {
  content: string;
}
interface UpdateInput extends WriteInput {
  expectedHash?: string;
}
interface MoveInput {
  from: string;
  to: string;
}
interface EditInput extends PathInput {
  oldText: string;
  newText: string;
  expectedHash: string;
  replaceAll: boolean;
}
interface EditResult {
  path: string;
  bytes: number;
  contentHash: string;
  occurrences: number;
}

export const filesCreate: RegisteredTool<WriteInput, { path: string; bytes: number }> = defineTool({
  name: "files.create",
  version: 1,
  description: "Create one new text file atomically after operator approval.",
  capability: "files",
  risk: "write",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: z.preprocess((value) => argumentObject(value, ["path", "content"]), z.strictObject({
    path: z.preprocess((value) => parsePath(value), z.string().min(1).max(FILE_PATH_MAX)),
    content: z.preprocess((value) => parseString(value, "content", FILE_BYTES_MAX), z.string().max(FILE_BYTES_MAX)),
  })),

  async execute(args, context) {
    const root = await ensureToolspace(context);
    // Missing parent directories are created beneath the toolspace root; the file itself is
    // never turned into a directory.
    const { target, parent } = await ensureParentDirectory(root, args.path, context);
    const existing = await inspectPath(root, args.path, { allowMissingFinal: true });
    if (existing.stat) throw new ToolExecutionError("conflict", "File already exists at that path.");
    const content = Buffer.from(args.content, "utf8");
    if (content.byteLength > FILE_BYTES_MAX) throw new ToolExecutionError("validation", `Content exceeds the ${FILE_BYTES_MAX}-byte operation limit.`);
    await atomicCreate(target, parent, content, context);
    return { path: args.path, bytes: content.byteLength };
  },
});

export const filesUpdate: RegisteredTool<UpdateInput, { path: string; bytes: number; contentHash: string }> = defineTool({
  name: "files.update",
  version: 1,
  description: "Atomically replace one text file, optionally requiring its expected SHA-256 hash.",
  capability: "files",
  risk: "write",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: z.preprocess((value) => {
    const input = argumentObject(value, ["path", "content", "expectedHash"]);
    if (input.expectedHash !== undefined && (typeof input.expectedHash !== "string" || !/^[a-f\d]{64}$/i.test(input.expectedHash))) {
      throw new InvalidToolArgumentError("expectedHash must be a SHA-256 hex digest");
    }
    return input;
  }, z.strictObject({
    path: z.preprocess((value) => parsePath(value), z.string().min(1).max(FILE_PATH_MAX)),
    content: z.preprocess((value) => parseString(value, "content", FILE_BYTES_MAX), z.string().max(FILE_BYTES_MAX)),
    expectedHash: z.string().length(64).transform((value) => value.toLowerCase()).optional(),
  })),

  async execute(args, context) {
    const root = await ensureToolspace(context);
    const { target, parent } = await checkParentDirectory(root, args.path);
    return withPathLocks(root, [args.path], async () => {
      const inspected = await inspectPath(root, args.path, { filesOnly: true });
      if (!inspected.stat) throw new ToolExecutionError("not_found", "No file exists at that path.");
      if (inspected.stat.size > FILE_BYTES_MAX) throw new ToolExecutionError("validation", `File exceeds the ${FILE_BYTES_MAX}-byte operation limit.`);
      const previous = await fs.readFile(target);
      if (previous.includes(0)) throw new ToolExecutionError("validation", "Binary file — use list to inspect.");
      let previousText: string;
      try {
        previousText = new TextDecoder("utf-8", { fatal: true }).decode(previous);
      } catch {
        throw new ToolExecutionError("validation", "The file is not valid UTF-8 text.");
      }
      if (args.expectedHash && sha256Hex(previousText) !== args.expectedHash) {
        throw new ToolExecutionError("conflict", "The file changed since it was read; update requires a matching expected hash.");
      }
      const content = Buffer.from(args.content, "utf8");
      if (content.byteLength > FILE_BYTES_MAX) throw new ToolExecutionError("validation", `Content exceeds the ${FILE_BYTES_MAX}-byte operation limit.`);
      await atomicReplace(root, args.path, target, parent, content, context);
      return { path: args.path, bytes: content.byteLength, contentHash: sha256Hex(content.toString("utf8")) };
    });
  },
});

export const filesMove: RegisteredTool<MoveInput, { from: string; to: string }> = defineTool({
  name: "files.move",
  version: 1,
  description: "Move one regular file to a new toolspace path without overwriting a target.",
  capability: "files",
  risk: "write",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: z.preprocess((value) => argumentObject(value, ["from", "to"]), z.strictObject({
    from: z.preprocess((value) => parsePath(value, "from"), z.string().min(1).max(FILE_PATH_MAX)),
    to: z.preprocess((value) => parsePath(value, "to"), z.string().min(1).max(FILE_PATH_MAX)),
  }).transform((value) => {
    if (value.from === value.to) throw new InvalidToolArgumentError("from and to must be different paths");
    return value;
  })),

  async execute(args, context) {
    const root = await ensureToolspace(context);
    await inspectPath(root, args.from, { filesOnly: true });
    const { target } = await checkParentDirectory(root, args.to);
    const destination = await inspectPath(root, args.to, { allowMissingFinal: true });
    if (destination.stat) throw new ToolExecutionError("conflict", "A file already exists at the destination.");
    return withPathLocks(root, [args.from, args.to], async () => {
      const sourceNow = await inspectPath(root, args.from, { filesOnly: true });
      const destinationNow = await inspectPath(root, args.to, { allowMissingFinal: true });
      if (destinationNow.stat) throw new ToolExecutionError("conflict", "A file already exists at the destination.");
      assertNotAborted(context);
      let linked = false;
      try {
        await fs.link(sourceNow.target, target);
        linked = true;
        await fs.unlink(sourceNow.target);
      } catch (error) {
        if (linked) await fs.unlink(target).catch(() => undefined);
        throw toSafeFsError(error, "A file already exists at the destination.");
      }
      return { from: args.from, to: args.to };
    });
  },
});

export const filesArchive: RegisteredTool<PathInput, { archivedAt: string }> = defineTool({
  name: "files.archive",
  version: 1,
  description: "Move one regular file into the private toolspace trash area; never permanently delete it.",
  capability: "files",
  risk: "destructive",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: z.preprocess((value) => argumentObject(value, ["path"]), z.strictObject({
    path: z.preprocess((value) => parsePath(value), z.string().min(1).max(FILE_PATH_MAX)),
  })),

  async execute(args, context) {
    const root = await ensureToolspace(context);
    await inspectPath(root, args.path, { filesOnly: true });
    return withPathLocks(root, [args.path], async () => {
      const sourceNow = await inspectPath(root, args.path, { filesOnly: true });
      const trashRoot = await ensureInternalDirectory(root, ".trash");
      const segments = args.path.split("/");
      let targetDirectory = trashRoot;
      for (const segment of segments.slice(0, -1)) {
        targetDirectory = path.join(targetDirectory, segment);
        try {
          await fs.mkdir(targetDirectory, { mode: 0o700 });
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw toSafeFsError(error, "The archive directory could not be created.");
        }
        const directoryStat = await fs.lstat(targetDirectory).catch(() => null);
        if (!directoryStat || directoryStat.isSymbolicLink() || !directoryStat.isDirectory()) {
          throw new ToolExecutionError("denied", "The archive destination is not a safe directory.");
        }
      }
      const archivedAt = new Date().toISOString();
      const destination = path.join(targetDirectory, `${segments.at(-1)}.${Date.now()}-${randomUUID()}`);
      assertNotAborted(context);
      let linked = false;
      try {
        await fs.link(sourceNow.target, destination);
        linked = true;
        await fs.unlink(sourceNow.target);
      } catch (error) {
        if (linked) await fs.unlink(destination).catch(() => undefined);
        throw toSafeFsError(error, "The file could not be archived safely.");
      }
      return { archivedAt };
    });
  },
});

export const filesEdit: RegisteredTool<EditInput, EditResult> = defineTool({
  name: "files.edit",
  version: 1,
  description: "Surgically replace text in one file; requires the current SHA-256 hash and approval.",
  capability: "files",
  risk: "write",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: z.preprocess((value) => {
    const input = argumentObject(value, ["path", "oldText", "newText", "expectedHash", "replaceAll"]);
    const oldText = parseString(input.oldText, "oldText", EDIT_TEXT_MAX);
    if (oldText.length < 1) throw new InvalidToolArgumentError("oldText must not be empty");
    parseString(input.newText, "newText", EDIT_TEXT_MAX);
    if (typeof input.expectedHash !== "string" || !/^[a-f\d]{64}$/i.test(input.expectedHash)) {
      throw new InvalidToolArgumentError("expectedHash must be a SHA-256 hex digest");
    }
    if (input.replaceAll !== undefined && typeof input.replaceAll !== "boolean") {
      throw new InvalidToolArgumentError("replaceAll must be a boolean");
    }
    return input;
  }, z.strictObject({
    path: z.preprocess((value) => parsePath(value), z.string().min(1).max(FILE_PATH_MAX)),
    oldText: z.string().min(1).max(EDIT_TEXT_MAX),
    newText: z.string().max(EDIT_TEXT_MAX),
    expectedHash: z.string().length(64).transform((value) => value.toLowerCase()),
    replaceAll: z.boolean().optional().transform((value) => value === true),
  })),

  async execute(args, context) {
    const root = await ensureToolspace(context);
    const { target, parent } = await checkParentDirectory(root, args.path);
    return withPathLocks(root, [args.path], async () => {
      const inspected = await inspectPath(root, args.path, { filesOnly: true });
      if (!inspected.stat) throw new ToolExecutionError("not_found", "No file exists at that path.");
      const { text: current } = await readTextFile(root, args.path);
      if (sha256Hex(current) !== args.expectedHash) {
        throw new ToolExecutionError("conflict", "The file changed since it was read; edit requires a matching expected hash.");
      }
      const occurrences = countOccurrences(current, args.oldText);
      if (occurrences === 0) {
        throw new ToolExecutionError("conflict", "The text to replace was not found in the file.");
      }
      if (occurrences > 1 && !args.replaceAll) {
        throw new ToolExecutionError("conflict", "The text to replace occurs more than once; set replaceAll to replace every occurrence.");
      }
      const next = args.replaceAll ? current.split(args.oldText).join(args.newText) : current.replace(args.oldText, args.newText);
      const content = Buffer.from(next, "utf8");
      if (content.byteLength > FILE_BYTES_MAX) {
        throw new ToolExecutionError("validation", `Content exceeds the ${FILE_BYTES_MAX}-byte operation limit.`);
      }
      await atomicReplace(root, args.path, target, parent, content, context);
      return { path: args.path, bytes: content.byteLength, contentHash: sha256Hex(next), occurrences };
    });
  },
});
