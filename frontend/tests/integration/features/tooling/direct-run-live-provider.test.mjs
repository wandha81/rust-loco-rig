import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

/**
 * N4.1 slice 8 — live-provider evidence (CR §11.17a). This test calls a real model provider, so it
 * runs ONLY when `RIMORA_LIVE_PROVIDER_TEST=1` and a real OpenAI key is set in `OPENAI_API_KEY`.
 * Otherwise it is skipped with a stated reason. A skip is not a pass: the sandbox that produced
 * this branch has no egress to model providers, so this test was NOT run there.
 */
const LIVE = process.env.RIMORA_LIVE_PROVIDER_TEST === "1" && Boolean(process.env.OPENAI_API_KEY);
const skip = LIVE ? false : "set RIMORA_LIVE_PROVIDER_TEST=1 and OPENAI_API_KEY to run against a real provider";

const scratch = mkdtempSync(path.join(tmpdir(), "rimora-n4-8-live-"));
const toolspace = path.join(scratch, "toolspace");
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db")}`;
delete process.env.TURSO_DATABASE_URL;
process.env.TOOL_HARNESS_ENABLED = "1";
process.env.TOOL_FILES_ENABLED = "1";
process.env.TOOLSPACE_ROOT = toolspace;

const OWNER = 9601;

before(async () => {
  if (skip) return;
  mkdirSync(toolspace, { recursive: true });
  const dbModule = await import("@/platform/db/client");
  const schema = await import("@/platform/db/schema/index");
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  await migrate(dbModule.db, { migrationsFolder: fileURLToPath(new URL("../../../../drizzle/", import.meta.url)) });
  await dbModule.client.execute({
    sql: "INSERT INTO agents (id, name, title, tier, room, is_owner, rank, is_retired) VALUES (?, 'Chief Executive', 'Lead', 'manager', 'office', 1, 'ceo', 0)",
    args: [OWNER],
  });
  const [model] = await dbModule.db.insert(schema.aiModels).values({
    label: "Live OpenAI", provider: "openai", baseUrl: "", modelId: process.env.RIMORA_LIVE_MODEL_ID || "gpt-4o-mini", note: "", headers: [],
  }).returning();
  const { eq } = await import("drizzle-orm");
  await dbModule.db.update(schema.agents).set({ modelId: model.id }).where(eq(schema.agents.id, OWNER));
});

after(() => {
  rmSync(scratch, { recursive: true, force: true });
});

test("live provider: the model narrates the real tool result and the source is the model", { skip }, async () => {
  const { runDirectTool } = await import("@/features/tooling/infrastructure/direct-run");
  const outcome = await runDirectTool({ agentId: OWNER, toolName: "files.list", toolVersion: 1, arguments: {} });
  assert.equal(outcome.ok, true, JSON.stringify(outcome));
  assert.equal(outcome.source, "model", `expected a model answer, got notice: ${outcome.notice}`);
  assert.ok(outcome.answer.length > 0);
  assert.equal(outcome.notice, null);
});
