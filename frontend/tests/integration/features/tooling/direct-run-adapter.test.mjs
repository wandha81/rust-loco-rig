import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, beforeEach, test } from "node:test";

/**
 * N4.1 slice 8 — database-level evidence for the CEO direct-run adapter (CR §11.17a). Runs the real
 * `runDirectTool` against a scratch SQLite database migrated with the app's own migrations.
 * Refusals are checked for "no request row written". The no-key and no-model narration branches
 * run without any network call (no provider key is set). Live-provider evidence is a separate file.
 */
const scratch = mkdtempSync(path.join(tmpdir(), "rimora-n4-8-direct-"));
const toolspace = path.join(scratch, "toolspace");
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db")}`;
delete process.env.TURSO_DATABASE_URL;
process.env.TOOL_HARNESS_ENABLED = "1";
process.env.TOOL_FILES_ENABLED = "1";
process.env.TOOLSPACE_ROOT = toolspace;
delete process.env.CEO_TOOLS_ENABLED;
delete process.env.CEO_TOOLS_ALLOWLIST;
for (const name of Object.keys(process.env)) {
  if (name.startsWith("OPENAI_API_KEY") || name.startsWith("ANTHROPIC_API_KEY") || name.startsWith("GEMINI_API_KEY") || name.startsWith("GOOGLE_API_KEY")) delete process.env[name];
}

const OWNER = 9501;
const STAFF = 9502;

let db;
let schema;
let eq;
let runDirectTool;
let PROVIDER_LABEL;
let MODEL_ID;

async function requestsFor(agentId) {
  return db.select().from(schema.toolExecutionRequests).where(eq(schema.toolExecutionRequests.principalAgentId, agentId));
}

async function setOwnerModel(modelId) {
  await db.update(schema.agents).set({ modelId }).where(eq(schema.agents.id, OWNER));
}

before(async () => {
  mkdirSync(path.join(toolspace, "listing"), { recursive: true });
  const dbModule = await import("@/platform/db/client");
  db = dbModule.db;
  schema = await import("@/platform/db/schema/index");
  ({ eq } = await import("drizzle-orm"));
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../../../../drizzle/", import.meta.url)) });
  ({ PROVIDER_LABEL } = await import("@/shared/model"));

  const { client } = dbModule;
  for (const [id, name, rank, owner] of [[OWNER, "Chief Executive", "ceo", 1], [STAFF, "Staff Bot", "staff", 0]]) {
    await client.execute({
      sql: "INSERT INTO agents (id, name, title, tier, room, is_owner, rank, is_retired) VALUES (?, ?, 'Lead', 'manager', 'office', ?, ?, 0)",
      args: [id, name, owner, rank],
    });
  }
  const [model] = await db.insert(schema.aiModels).values({
    label: "Scratch OpenAI",
    provider: "openai",
    baseUrl: "",
    modelId: "scratch-model",
    note: "",
    headers: [],
  }).returning();
  MODEL_ID = model.id;
  await setOwnerModel(MODEL_ID);

  ({ runDirectTool } = await import("@/features/tooling/infrastructure/direct-run"));
});

after(() => {
  rmSync(scratch, { recursive: true, force: true });
});

beforeEach(async () => {
  process.env.TOOL_HARNESS_ENABLED = "1";
  delete process.env.CEO_TOOLS_ENABLED;
  delete process.env.CEO_TOOLS_ALLOWLIST;
  await setOwnerModel(MODEL_ID);
});

test("a non-owner bot is refused, and no request row is written for it", async () => {
  const outcome = await runDirectTool({ agentId: STAFF, toolName: "files.list", toolVersion: 1, arguments: { path: "listing" } });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.tool.status, "refused");
  assert.equal(outcome.answer, "Only the workspace owner-CEO may run a tool directly.");
  assert.equal((await requestsFor(STAFF)).length, 0);
});

test("the owner's read-only run succeeds, records a system request, and uses the no-key notice", async () => {
  const outcome = await runDirectTool({ agentId: OWNER, toolName: "files.list", toolVersion: 1, arguments: { path: "listing" } });
  assert.equal(outcome.ok, true, JSON.stringify(outcome));
  assert.equal(outcome.tool.status, "succeeded");
  assert.ok(outcome.tool.requestId);
  assert.equal(outcome.source, "local");
  assert.equal(outcome.notice, `No ${PROVIDER_LABEL.openai} API key is configured, so the workspace answered from the tool result.`);
  assert.match(outcome.answer, /^files\.list ran directly — no approval was requested\./);

  const [row] = await requestsFor(OWNER);
  assert.equal(row.requestId, outcome.tool.requestId);
  assert.equal(row.status, "succeeded");
  assert.equal(row.principalSource, "system");
  assert.equal(row.source, "system");
  assert.ok(row.idempotencyKey.startsWith(`console:${OWNER}:`));
});

test("a mutation runs directly, without the approval queue: the file is created and no approval is written", async () => {
  const outcome = await runDirectTool({
    agentId: OWNER,
    toolName: "files.create",
    toolVersion: 1,
    arguments: { path: "direct/note.txt", content: "from the console" },
  });
  assert.equal(outcome.ok, true, JSON.stringify(outcome));
  assert.equal(outcome.tool.status, "succeeded");
  assert.equal(readFileSync(path.join(toolspace, "direct/note.txt"), "utf8"), "from the console");
  const row = await db.select().from(schema.toolExecutionRequests).where(eq(schema.toolExecutionRequests.requestId, outcome.tool.requestId)).then((rows) => rows[0]);
  assert.equal(row.status, "succeeded");
  const approvals = await db.select().from(schema.toolApprovals).where(eq(schema.toolApprovals.requestId, outcome.tool.requestId));
  assert.equal(approvals.length, 0, "the console never writes an approval row");
});

test("invalid arguments are reported as invalid, run nothing, and leave no file", async () => {
  const outcome = await runDirectTool({ agentId: OWNER, toolName: "files.create", toolVersion: 1, arguments: { path: "invalid/x.txt" } });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.tool.status, "invalid");
  assert.match(outcome.answer, /^files\.create did not run: /, "an invalid request must not be narrated as having run");
  assert.equal(existsSync(path.join(toolspace, "invalid/x.txt")), false);
});

test("an unregistered tool is refused with no request row", async () => {
  const outcome = await runDirectTool({ agentId: OWNER, toolName: "no.such.tool", toolVersion: 1, arguments: {} });
  assert.equal(outcome.tool.status, "refused");
  assert.equal(outcome.answer, "no.such.tool is not a registered tool.");
  assert.equal((await requestsFor(OWNER)).filter((row) => row.toolName === "no.such.tool").length, 0);
});

test("CEO_TOOLS_ENABLED=0 disables the console: refused, nothing executed", async () => {
  process.env.CEO_TOOLS_ENABLED = "0";
  const before = (await requestsFor(OWNER)).length;
  const outcome = await runDirectTool({ agentId: OWNER, toolName: "files.list", toolVersion: 1, arguments: { path: "listing" } });
  assert.equal(outcome.answer, "The CEO tools console is disabled (CEO_TOOLS_ENABLED).");
  assert.equal((await requestsFor(OWNER)).length, before);
});

test("the allowlist governs execution: a tool outside it is refused even though it is registered", async () => {
  process.env.CEO_TOOLS_ALLOWLIST = "database";
  const before = (await requestsFor(OWNER)).length;
  const outcome = await runDirectTool({ agentId: OWNER, toolName: "files.list", toolVersion: 1, arguments: { path: "listing" } });
  assert.equal(outcome.answer, "files.list is not enabled for the CEO tools console.");
  assert.equal((await requestsFor(OWNER)).length, before);
});

test("the harness switch off refuses the run with no request row", async () => {
  process.env.TOOL_HARNESS_ENABLED = "0";
  const before = (await requestsFor(OWNER)).length;
  const outcome = await runDirectTool({ agentId: OWNER, toolName: "files.list", toolVersion: 1, arguments: { path: "listing" } });
  assert.equal(outcome.answer, "The tool harness is off for this workspace, so no tool can run.");
  assert.equal((await requestsFor(OWNER)).length, before);
});

test("with no model assigned, the no-model notice is used and the local answer stands", async () => {
  await setOwnerModel(null);
  const outcome = await runDirectTool({ agentId: OWNER, toolName: "files.list", toolVersion: 1, arguments: { path: "listing" } });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.source, "local");
  assert.equal(outcome.notice, "No model is assigned to this bot, so the workspace answered from the tool result.");
});
