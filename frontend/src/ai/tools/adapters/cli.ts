import "server-only";
import { spawn } from "node:child_process";
import { realpath, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { defineTool } from "@/ai/tools/define-tool";
import type { JsonSchema, RegisteredToolEntry } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { resolveToolspaceRoot } from "@/features/tooling";
import { bwrapArgv } from "@/platform/isolation/bwrap-argv";
import { envIsLiteral } from "@/platform/config/env";
import { envValue } from "@/platform/config/env";

const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_TIMEOUT_MS = 30_000;
const MAX_STREAM_BYTES = 16_384;
const CHILD_ENV_PASSTHROUGH = ["PATH", "LANG", "TZ"] as const;

const cliRunSchema = z
  .object({
    command: z.string().trim().min(1).max(200).describe("Executable name (e.g. 'git', 'node', 'ls')."),
    args: z.array(z.string().max(1_000)).max(50).describe("Explicit argument list passed without shell interpolation.").optional(),
    cwd: z.string().trim().max(260).describe("Optional relative working directory inside the toolspace.").optional(),
    timeoutMs: z.number().int().min(500).max(MAX_TIMEOUT_MS).describe("Execution timeout in milliseconds (default 10000, max 30000).").optional(),
  })
  .strict();

function parseCommandAllowlist(raw: string | undefined): ReadonlySet<string> {
  return new Set(
    (raw ?? "")
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean),
  );
}

const ISOLATION_REFUSAL = "CLI isolation is not configured; refusing to run unconfined.";

/**
 * N2.1 fail-closed gate: host CLI execution runs only inside a per-run bubblewrap view. Anything
 * other than an explicit `TOOL_CLI_ISOLATION=bwrap` refuses before any process is started.
 */
function isolationConfigured(): boolean {
  return envIsLiteral("TOOL_CLI_ISOLATION", "bwrap");
}

function cliDenied(detail: string): ToolExecutionError {
  return new ToolExecutionError("denied", detail);
}

async function resolveSafeCwd(relativeCwd?: string): Promise<{ root: string; cwd: string }> {
  try {
    const root = await realpath(/* turbopackIgnore: true */ resolveToolspaceRoot());
    if (!(await stat(root)).isDirectory()) throw new Error("Root is not a directory");

    if (relativeCwd && path.isAbsolute(relativeCwd)) {
      throw cliDenied("CLI working directory must stay inside the configured toolspace.");
    }
    const candidate = path.resolve(root, relativeCwd || ".");
    const lexicalRelative = path.relative(root, candidate);
    if (lexicalRelative.startsWith("..") || path.isAbsolute(lexicalRelative)) {
      throw cliDenied("CLI working directory must stay inside the configured toolspace.");
    }

    const cwd = await realpath(/* turbopackIgnore: true */ candidate);
    if (!(await stat(cwd)).isDirectory()) throw new Error("Working directory is not a directory");
    const realRelative = path.relative(root, cwd);
    if (realRelative.startsWith("..") || path.isAbsolute(realRelative)) {
      throw cliDenied("CLI working directory must stay inside the configured toolspace.");
    }
    return { root, cwd };
  } catch (error) {
    if (error instanceof ToolExecutionError) throw error;
    throw cliDenied("CLI working directory must stay inside the configured toolspace.");
  }
}

/**
 * The spawn cwd is confined to the toolspace, but an allowlisted binary could still be
 * pointed at the host tree through its arguments. Absolute arguments and `..` traversals
 * must therefore resolve inside the root (relative subpaths cannot escape the cwd).
 */
function cliArgsStayInsideWorkspace(args: readonly string[], root: string, cwd: string): boolean {
  const inside = (candidate: string) => candidate === root || candidate.startsWith(`${root}${path.sep}`);
  for (const arg of args) {
    if (path.isAbsolute(arg)) {
      if (!inside(path.resolve(arg))) return false;
    } else if (arg.includes("..")) {
      if (!inside(path.resolve(cwd, arg))) return false;
    }
  }
  return true;
}

function buildChildEnvironment(root: string): NodeJS.ProcessEnv {
  // Next's ProcessEnv augmentation marks NODE_ENV as required at type level. The
  // child deliberately must not inherit it, so keep the runtime object minimal.
  const env = { HOME: root } as unknown as NodeJS.ProcessEnv;
  for (const key of CHILD_ENV_PASSTHROUGH) {
    const value = envValue(key);
    if (value !== undefined) env[key] = value;
  }
  return env;
}

function parseCliInput(raw: unknown) {
  const parsed = cliRunSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ToolExecutionError("validation", "Invalid argument: expected CLI command object.");
  }
  return parsed.data;
}

// The historical provider contract omits runtime-only length limits. Project those
// keywords out of the generated schema without changing the parser or its checks.
function projectCliWireSchema(schema: JsonSchema): JsonSchema {
  const { type, additionalProperties, required, properties, ...rest } = schema;
  const command = properties!.command;
  const args = properties!.args as JsonSchema & { maxItems?: number };
  const cwd = properties!.cwd;
  delete command.minLength;
  delete command.maxLength;
  delete args.maxItems;
  delete args.items!.maxLength;
  delete cwd.maxLength;
  return { type, additionalProperties, required, properties, ...rest };
}

export const cliRunTool: RegisteredToolEntry = defineTool({
  name: "cli.run",
  version: 1,
  capability: "cli",
  risk: "write",
  approval: "required",
  timeoutMs: MAX_TIMEOUT_MS,
  maxResultBytes: MAX_STREAM_BYTES * 2,
  description:
    "Run an explicitly allowlisted CLI command with stdio capture (no shell) inside the configured toolspace.",
  input: cliRunSchema,
  projectWireSchema: projectCliWireSchema,
  mapValidationError: () => new ToolExecutionError("validation", "Invalid argument: expected CLI command object."),
  async authorize(args) {
    if (!isolationConfigured()) return { ok: false, reason: ISOLATION_REFUSAL };
    const allowed = parseCommandAllowlist(envValue("TOOL_CLI_ALLOWLIST"));
    if (allowed.size === 0) {
      return { ok: false, reason: "CLI command is not allowed by TOOL_CLI_ALLOWLIST." };
    }
    if (!args) return { ok: true };
    const parsed = cliRunSchema.safeParse(args);
    if (!parsed.success) return { ok: false, reason: "Invalid CLI arguments." };
    if (!allowed.has(parsed.data.command)) {
      return { ok: false, reason: "CLI command is not allowed by TOOL_CLI_ALLOWLIST." };
    }
    try {
      const { root, cwd } = await resolveSafeCwd(parsed.data.cwd);
      if (!cliArgsStayInsideWorkspace(parsed.data.args ?? [], root, cwd)) {
        return { ok: false, reason: "CLI arguments must stay inside the configured toolspace." };
      }
      return { ok: true };
    } catch {
      return { ok: false, reason: "CLI working directory must stay inside the configured toolspace." };
    }
  },
  async execute(rawArgs: unknown) {
    if (!isolationConfigured()) throw cliDenied(ISOLATION_REFUSAL);
    const input = parseCliInput(rawArgs);
    const allowed = parseCommandAllowlist(envValue("TOOL_CLI_ALLOWLIST"));
    if (!allowed.has(input.command)) {
      throw cliDenied("CLI command is not allowed by TOOL_CLI_ALLOWLIST.");
    }
    const { root, cwd } = await resolveSafeCwd(input.cwd);
    if (!cliArgsStayInsideWorkspace(input.args ?? [], root, cwd)) {
      throw cliDenied("CLI arguments must stay inside the configured toolspace.");
    }
    const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const args = input.args ?? [];

    return await new Promise((resolve, reject) => {
      const env = buildChildEnvironment(root);
      const plan = bwrapArgv({
        root,
        cwd,
        command: input.command,
        args,
        env: env as Record<string, string>,
      });
      const child = spawn(envValue("TOOL_CLI_BWRAP_PATH") || "bwrap", plan, {
        cwd,
        // The wrapper only needs PATH to resolve itself; the confined child gets its own env (--clearenv).
        // Same ProcessEnv cast as buildChildEnvironment: the type demands NODE_ENV, which must not be inherited.
        env: { PATH: envValue("PATH") ?? "" } as unknown as NodeJS.ProcessEnv,
        shell: false,
        stdio: ["ignore", "pipe", "pipe"],
      });

      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      let stdoutBytes = 0;
      let stderrBytes = 0;
      let stdoutTruncated = false;
      let stderrTruncated = false;
      let timedOut = false;

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, timeoutMs);

      child.stdout?.on("data", (chunk: Buffer) => {
        if (stdoutBytes < MAX_STREAM_BYTES) {
          const slice = chunk.subarray(0, MAX_STREAM_BYTES - stdoutBytes);
          stdoutChunks.push(slice);
          stdoutBytes += slice.length;
          if (slice.length < chunk.length) stdoutTruncated = true;
        } else {
          stdoutTruncated = true;
        }
      });

      child.stderr?.on("data", (chunk: Buffer) => {
        if (stderrBytes < MAX_STREAM_BYTES) {
          const slice = chunk.subarray(0, MAX_STREAM_BYTES - stderrBytes);
          stderrChunks.push(slice);
          stderrBytes += slice.length;
          if (slice.length < chunk.length) stderrTruncated = true;
        } else {
          stderrTruncated = true;
        }
      });

      child.on("error", (error: NodeJS.ErrnoException) => {
        clearTimeout(timer);
        if (error.code === "ENOENT") {
          // The spawned binary is the isolation wrapper: if it is missing, nothing runs unconfined.
          reject(cliDenied("CLI isolation is unavailable; refusing to run unconfined."));
          return;
        }
        reject(new ToolExecutionError("internal", "The tool could not complete safely."));
      });

      child.on("close", (exitCode, signal) => {
        clearTimeout(timer);
        resolve({
          command: input.command,
          args,
          cwd: path.relative(root, cwd) || ".",
          exitCode,
          signal,
          timedOut,
          stdout: Buffer.concat(stdoutChunks).toString("utf8"),
          stderr: Buffer.concat(stderrChunks).toString("utf8"),
          stdoutTruncated,
          stderrTruncated,
        });
      });
    });
  },
});
