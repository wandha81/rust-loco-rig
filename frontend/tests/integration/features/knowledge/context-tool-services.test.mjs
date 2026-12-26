import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

/**
 * WP3 slice 3f context-write binding, end to end at the adapter boundary: the
 * `rimora.contexts.*` AI tools no longer import the context operations from
 * `features/tooling`. They receive them through `context.services.contexts`
 * (bound by the orchestrator composition root in production). Unbound
 * contexts fail closed; bound contexts write through the owning feature's
 * operations. Scratch SQLite DB migrated with the app's own migrations.
 */
const scratch = mkdtempSync(path.join(tmpdir(), "rimora-wp3-context-tool-"));
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db")}`;
process.env.TOOL_RIMORA_API_ENABLED = "1";
delete process.env.TURSO_DATABASE_URL;

const CTO = 9901;

let client;
let createTool;
let listTool;
let contextOps;

function context(services) {
  return {
    principal: { agentId: CTO, source: "system" },
    requestId: "11111111-2222-4333-8444-555555555557",
    correlationId: "wp3-test",
    toolRoot: scratch,
    ...(services ? { services } : {}),
  };
}

before(async () => {
  const dbModule = await import("@/platform/db/client");
  client = dbModule.client;
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  const migrationsFolder = fileURLToPath(new URL("../../../../drizzle/", import.meta.url));
  await migrate(dbModule.db, { migrationsFolder });

  await client.execute({
    sql: "INSERT INTO agents (id, name, title, tier, room, is_owner, rank, is_retired) VALUES (?, 'Chief Bot', 'CTO', 'manager', 'office', 0, 'cto', 0)",
    args: [CTO],
  });

  const { TOOLS } = await import("@/ai/tools/registry");
  createTool = TOOLS.find((tool) => tool.name === "rimora.contexts.create");
  assert.ok(createTool, "rimora.contexts.create must be registered");
  listTool = TOOLS.find((tool) => tool.name === "rimora.contexts.list");
  assert.ok(listTool, "rimora.contexts.list must be registered");
  contextOps = await import("@/features/knowledge/infrastructure/rimora-context-operations");
});

after(async () => {
  try { await client?.close?.(); } catch { /* already closed */ }
  rmSync(scratch, { recursive: true, force: true });
});

const CREATE_ARGS = {
  title: "Tool Context Doc",
  body: "# Heading\n\nSome body text for the tool-created context document.",
  audience: "cto",
};

test("unbound execution context fails closed and writes nothing", async () => {
  await assert.rejects(
    () => createTool.execute(CREATE_ARGS, context(null)),
    (error) => error.name === "ToolExecutionError"
      && error.category === "internal"
      && /unavailable in this execution context/.test(error.message),
  );
  const rows = await client.execute({ sql: "SELECT COUNT(*) AS n FROM context_documents" });
  assert.equal(Number(rows.rows[0]?.n), 0);
});

test("bound context services create and list through the owning feature's operations", async () => {
  // Same binding shape the orchestrator composition root installs.
  const services = {
    contexts: {
      create: contextOps.createRimoraContext,
      list: contextOps.listRimoraContexts,
    },
  };
  const created = await createTool.execute(CREATE_ARGS, context(services));
  assert.equal(created.title, "Tool Context Doc");
  assert.equal(created.audience, "cto");

  const stored = await client.execute({
    sql: "SELECT title, audience, author_id FROM context_documents WHERE id = ?",
    args: [created.id],
  });
  assert.equal(stored.rows[0]?.title, "Tool Context Doc");
  assert.equal(stored.rows[0]?.audience, "cto");
  assert.equal(stored.rows[0]?.author_id, CTO);

  const listed = await listTool.execute({ limit: 10, offset: 0 }, context(services));
  assert.ok(listed.documents.some((doc) => doc.id === created.id));
  assert.equal(typeof listed.sharedContext.notes, "string");
});
