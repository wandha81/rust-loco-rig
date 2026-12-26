import assert from "node:assert/strict";
import { execFileSync, execFile } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { after, before, test } from "node:test";

/**
 * N2.1 escape tests — REAL escapes against a bubblewrap binary. They SKIP only when no `bwrap` is
 * available. Each escape must be refused by the OS view, not by string screening, and each test has
 * a positive or negative control so a broken command cannot pass silently.
 */
const execFileAsync = promisify(execFile);
const BWRAP = process.env.TOOL_CLI_BWRAP_PATH || "bwrap";
function bwrapAvailable() {
  try {
    execFileSync(BWRAP, ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}
const HAS_BWRAP = bwrapAvailable();
const SKIP = HAS_BWRAP ? false : "bwrap not installed (set TOOL_CLI_BWRAP_PATH)";
const SECRET = "HOST-SECRET-VALUE";

const scratch = mkdtempSync(path.join(tmpdir(), "rimora-n2-1-escape-"));
const toolspace = path.join(scratch, "toolspace");
const secretPath = path.join(scratch, "host-secret.txt");

let cliRunTool;

before(async () => {
  if (!HAS_BWRAP) return;
  mkdirSync(path.join(toolspace, "project"), { recursive: true });
  writeFileSync(secretPath, SECRET);
  writeFileSync(path.join(toolspace, "project", "inside.txt"), "INSIDE-OK");
  // Intermediate FILE symlink inside the toolspace, pointing at a host file outside it.
  symlinkSync(secretPath, path.join(toolspace, "project", "file-escape.txt"));
  // Intermediate DIRECTORY symlink: the lexical checks see only `dir-escape/...`, never `..` or `/`.
  symlinkSync(scratch, path.join(toolspace, "project", "dir-escape"));
  process.env.TOOLSPACE_ROOT = toolspace;
  process.env.TOOL_CLI_ENABLED = "1";
  process.env.TOOL_CLI_ISOLATION = "bwrap";
  process.env.TOOL_CLI_ALLOWLIST = "cat,ls";
  process.env.TOOL_CLI_BWRAP_PATH = BWRAP;
  ({ cliRunTool } = await import("@/ai/tools/adapters/cli"));
});

after(() => {
  rmSync(scratch, { recursive: true, force: true });
});

test("control: the confined command really runs and reads a file inside the toolspace", { skip: SKIP }, async () => {
  const result = await cliRunTool.execute({ command: "cat", args: ["inside.txt"], cwd: "project" });
  assert.equal(result.exitCode, 0);
  assert.equal(result.stdout, "INSIDE-OK");
});

test("control: without confinement the same secret IS readable on the host (the threat is real)", { skip: SKIP }, async () => {
  const { stdout } = await execFileAsync("cat", [secretPath]);
  assert.equal(stdout, SECRET);
});

test("escape: an intermediate file symlink to a host file is refused by the OS view", { skip: SKIP }, async () => {
  const result = await cliRunTool.execute({ command: "cat", args: ["file-escape.txt"], cwd: "project" }).catch((error) => error);
  const output = result instanceof Error ? "" : String(result.stdout) + String(result.stderr);
  assert.ok(!output.includes(SECRET), "the host secret must not reach the output");
  assert.ok(result instanceof Error || result.exitCode !== 0, "the read must fail, not succeed");
});

test("escape: an intermediate DIRECTORY symlink to the host tree is refused by the OS view", { skip: SKIP }, async () => {
  const result = await cliRunTool.execute({ command: "cat", args: ["dir-escape/host-secret.txt"], cwd: "project" }).catch((error) => error);
  const output = result instanceof Error ? "" : String(result.stdout) + String(result.stderr);
  assert.ok(!output.includes(SECRET), "the host secret must not be reachable through a directory symlink");
  assert.ok(result instanceof Error || result.exitCode !== 0, "the read must fail");
});

test("escape: listing the host tree through a directory symlink shows no host content", { skip: SKIP }, async () => {
  const result = await cliRunTool.execute({ command: "ls", args: ["dir-escape"], cwd: "project" }).catch((error) => error);
  const output = result instanceof Error ? "" : String(result.stdout) + String(result.stderr);
  assert.ok(!output.includes("host-secret.txt"), "the host scratch directory must not be listed");
});

test("escape: absolute and parent-relative arguments are refused before any process starts", { skip: SKIP }, async () => {
  await assert.rejects(cliRunTool.execute({ command: "cat", args: [secretPath], cwd: "." }), /toolspace/);
  await assert.rejects(cliRunTool.execute({ command: "cat", args: ["../../host-secret.txt"], cwd: "project" }), /toolspace/);
});

test("gate: with isolation not configured the CLI refuses before any process starts", async () => {
  const previous = process.env.TOOL_CLI_ISOLATION;
  delete process.env.TOOL_CLI_ISOLATION;
  try {
    const { cliRunTool: tool } = await import("@/ai/tools/adapters/cli");
    const decision = await tool.authorize({ command: "cat", args: [], cwd: "." });
    assert.equal(decision.ok, false);
    await assert.rejects(tool.execute({ command: "cat", args: [], cwd: "." }), /refusing to run unconfined/);
  } finally {
    if (previous === undefined) delete process.env.TOOL_CLI_ISOLATION;
    else process.env.TOOL_CLI_ISOLATION = previous;
  }
});

test("gate: a missing wrapper binary denies the run rather than running unconfined", { skip: SKIP }, async () => {
  const previous = process.env.TOOL_CLI_BWRAP_PATH;
  process.env.TOOL_CLI_BWRAP_PATH = path.join(scratch, "no-such-bwrap");
  try {
    await assert.rejects(cliRunTool.execute({ command: "cat", args: ["inside.txt"], cwd: "project" }), /refusing to run unconfined|unavailable/);
  } finally {
    process.env.TOOL_CLI_BWRAP_PATH = previous;
  }
});
