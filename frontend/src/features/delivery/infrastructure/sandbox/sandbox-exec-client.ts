import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agents, projectMembers, projects } from "@/platform/db/schema/index";
import { requireStaffAccess } from "@/features/identity";
import { SandboxExecClientError, executeSandboxExecTransportOnce, SANDBOX_EXEC_COMPILED_TOOLS } from "./sandbox-exec-transport";
import { isExecPlainText, isSafeExecRelPath } from "./sandbox-exec-paths";
import { envValue } from "@/platform/config/env";

export { isExecPlainText, isSafeExecRelPath };

/**
 * Authorized control-plane client for sandbox.v2 bounded execution runs
 * (sandbox-worker/exec_server.py, opt-in `sandbox-exec` Compose profile).
 *
 * Governance (all fail closed, mirroring `sandbox-client.ts`):
 * - a real staff session (`requireStaffAccess` mode `session`; demo never qualifies);
 * - `SANDBOX_EXEC_ENABLED === "true"` AND `SANDBOX_EXEC_GOVERNANCE_ENABLED === "true"`
 *   (exact-literal gates; both default off);
 * - the project must be active, in `SANDBOX_EXEC_ALLOWED_PROJECTS`, and the target
 *   agent must be a non-retired member of it;
 * - every tool must be compiled (mirrored from sandbox-worker/toolchain.py) and in
 *   `SANDBOX_EXEC_ALLOWED_TOOLS`;
 * - staged baseline/candidate files are bounded, text-only, and path-restricted
 *   (no `.git/`, no `.env*`, no key material, no traversal, no absolute paths).
 *
 * This module never spawns processes, never touches the host tool harness
 * (`TOOL_CLI_*` / `src/ai/tools/adapters/cli.ts`), never falls back to the v1
 * worker or the sidecar, and never pushes, merges, flips flags, or releases:
 * the returned patch artifact is review-only input for humans. Autonomous
 * execution remains refused by `cr-graph` (`p2_execution_blocked`) regardless of
 * these flags.
 */

const MAX_BASELINE_FILES = 256;
const MAX_BASELINE_FILE_BYTES = 524_288;
const MAX_BASELINE_TOTAL_BYTES = 8_388_608;
const MAX_CHANGE_FILES = 64;
const MAX_CHANGE_TOTAL_BYTES = 4_194_304;
const MAX_DELETED_PATHS = 64;
const MAX_TOOLS = 8;
const MAX_TIMEOUT_MS = 600_000;
const EXEC_ARG_CONTROL = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;

const projectAllowlist = () => new Set((envValue("SANDBOX_EXEC_ALLOWED_PROJECTS") ?? "").split(",").filter((item) => /^\d+$/.test(item)).map(Number));
const toolAllowlist = () => new Set((envValue("SANDBOX_EXEC_ALLOWED_TOOLS") ?? "").split(",").filter(Boolean));

export interface SandboxExecFileInput {
  path: string;
  content: string;
}

export interface SandboxExecToolInput {
  id: string;
  args?: string[];
  cwd?: string;
}

function validateFileList(files: unknown, kind: "baseline" | "changes"): SandboxExecFileInput[] {
  if (!Array.isArray(files)) throw new SandboxExecClientError("sandbox_unavailable");
  if (kind === "baseline" && (files.length < 1 || files.length > MAX_BASELINE_FILES)) throw new SandboxExecClientError("sandbox_unavailable");
  if (kind === "changes" && files.length > MAX_CHANGE_FILES) throw new SandboxExecClientError("sandbox_unavailable");
  const seen = new Set<string>();
  let total = 0;
  const maxFileBytes = MAX_BASELINE_FILE_BYTES;
  const maxTotal = kind === "baseline" ? MAX_BASELINE_TOTAL_BYTES : MAX_CHANGE_TOTAL_BYTES;
  for (const file of files as SandboxExecFileInput[]) {
    if (!file || typeof file !== "object" || typeof file.path !== "string" || typeof file.content !== "string") {
      throw new SandboxExecClientError("sandbox_unavailable");
    }
    if (!isSafeExecRelPath(file.path) || !isExecPlainText(file.content) || seen.has(file.path)) {
      throw new SandboxExecClientError("sandbox_unavailable");
    }
    const bytes = Buffer.byteLength(file.content, "utf8");
    if (bytes > maxFileBytes) throw new SandboxExecClientError("sandbox_unavailable");
    total += bytes;
    if (total > maxTotal) throw new SandboxExecClientError("sandbox_unavailable");
    seen.add(file.path);
  }
  return files as SandboxExecFileInput[];
}

/** Execute one bounded, human-authorized verification run in the isolated sandbox.v2 worker. */
export async function executeAuthorizedSandboxExecRun(input: {
  projectId: number;
  agentId: number;
  /** Pristine baseline worktree content (path + text content). */
  files: SandboxExecFileInput[];
  /** Candidate changes: new or modified text files. */
  changes?: SandboxExecFileInput[];
  /** Baseline paths the candidate deletes. */
  deletedPaths?: string[];
  /** Compiled tool selections; each id must also be operator-allowlisted. */
  tools: SandboxExecToolInput[];
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<Record<string, unknown>> {
  const access = await requireStaffAccess();
  const timeoutMs = input.timeoutMs ?? 120_000;
  if (access.mode !== "session" || envValue("SANDBOX_EXEC_ENABLED") !== "true"
    || envValue("SANDBOX_EXEC_GOVERNANCE_ENABLED") !== "true"
    || !Number.isSafeInteger(input.projectId) || input.projectId < 1
    || !Number.isSafeInteger(input.agentId) || input.agentId < 1
    || !projectAllowlist().has(input.projectId)
    || !Array.isArray(input.tools) || input.tools.length < 1 || input.tools.length > MAX_TOOLS
    || !Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new SandboxExecClientError("sandbox_unavailable");
  }

  const allowed = toolAllowlist();
  const tools = (input.tools as SandboxExecToolInput[]).map((tool) => {
    if (!tool || typeof tool !== "object" || typeof tool.id !== "string"
      || !(SANDBOX_EXEC_COMPILED_TOOLS as readonly string[]).includes(tool.id) || !allowed.has(tool.id)) {
      throw new SandboxExecClientError("sandbox_unavailable");
    }
    const args = tool.args ?? [];
    if (!Array.isArray(args) || args.length > 16
      || !args.every((arg) => typeof arg === "string" && arg.length <= 255 && !EXEC_ARG_CONTROL.test(arg)
        && (arg.startsWith("-") || isSafeExecRelPath(arg)))) {
      throw new SandboxExecClientError("sandbox_unavailable");
    }
    const cwd = tool.cwd ?? ".";
    if (cwd !== "." && !isSafeExecRelPath(cwd)) throw new SandboxExecClientError("sandbox_unavailable");
    return { id: tool.id, args, cwd };
  });

  const files = validateFileList(input.files, "baseline");
  const changes = input.changes === undefined ? [] : validateFileList(input.changes, "changes");
  const deletedPaths = input.deletedPaths ?? [];
  if (!Array.isArray(deletedPaths) || deletedPaths.length > MAX_DELETED_PATHS) throw new SandboxExecClientError("sandbox_unavailable");
  const baselinePaths = new Set(files.map((file) => file.path));
  const changePaths = new Set(changes.map((file) => file.path));
  const seenDeleted = new Set<string>();
  for (const path of deletedPaths as string[]) {
    if (typeof path !== "string" || !isSafeExecRelPath(path) || !baselinePaths.has(path)
      || changePaths.has(path) || seenDeleted.has(path)) {
      throw new SandboxExecClientError("sandbox_unavailable");
    }
    seenDeleted.add(path);
  }

  const [project] = await db.select({ id: projects.id }).from(projects)
    .where(and(eq(projects.id, input.projectId), isNull(projects.archivedAt))).limit(1);
  const [member] = await db.select({ id: agents.id })
    .from(projectMembers).innerJoin(agents, eq(agents.id, projectMembers.agentId))
    .where(and(eq(projectMembers.projectId, input.projectId), eq(projectMembers.agentId, input.agentId), eq(agents.isRetired, false))).limit(1);
  if (!project || !member) throw new SandboxExecClientError("sandbox_unavailable");

  const requestId = randomBytes(18).toString("base64url");
  const request = {
    contractVersion: "sandbox.v2",
    requestId,
    principal: { agentId: input.agentId, projectId: input.projectId },
    baseline: { files: files.map(({ path, content }) => ({ path, contentBase64: Buffer.from(content, "utf8").toString("base64") })) },
    changes: { files: changes.map(({ path, content }) => ({ path, contentBase64: Buffer.from(content, "utf8").toString("base64") })), deletedPaths },
    tools,
    limits: { maxOutputBytes: 131_072, maxPatchBytes: 262_144, maxPatchFiles: 64 },
    timeoutMs,
  };
  return executeSandboxExecTransportOnce({ request, timeoutMs: Math.min(660_000, timeoutMs + 10_000), signal: input.signal });
}