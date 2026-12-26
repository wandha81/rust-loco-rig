import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

/**
 * WP3 slice 3m workflow-read binding, end to end at the adapter boundary:
 * the `rimora.workflows.list` AI tool no longer imports the workflow read
 * from `features/tooling`. It receives it through
 * `context.services.delegations` (bound by the orchestrator composition
 * root in production), because delegation owns the executable-runtime
 * profile semantics the read reports. Unbound contexts fail closed; bound
 * contexts seed and list the workflow library templates. Scratch SQLite
 * DB migrated with the app's own migrations; clean enterprise mode keeps
 * the demo seed out of the workflow seeding path.
 */
const scratch = mkdtempSync(path.join(tmpdir(), "rimora-wp3-workflow-tool-"));
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db")}`;
process.env.TOOL_RIMORA_API_ENABLED = "1";
delete process.env.TURSO_DATABASE_URL;

const CTO = 9901;

let client;
let listTool;
let workflowOps;

function context(services) {
  return {
    principal: { agentId: CTO, source: "system" },
    requestId: "11111111-2222-4333-8444-555555555565",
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
  await client.execute({
    sql: "INSERT INTO app_state (key, value) VALUES ('enterprise-mode', 'clean')",
  });

  const { TOOLS } = await import("@/ai/tools/registry");
  listTool = TOOLS.find((tool) => tool.name === "rimora.workflows.list");
  assert.ok(listTool, "rimora.workflows.list must be registered");
  workflowOps = await import("@/features/delegation/infrastructure/rimora-workflow-reads");
});

after(async () => {
  try { await client?.close?.(); } catch { /* already closed */ }
  rmSync(scratch, { recursive: true, force: true });
});

test("unbound execution context fails closed and seeds nothing", async () => {
  await assert.rejects(
    () => listTool.execute({}, context(null)),
    (error) => error.name === "ToolExecutionError"
      && error.category === "internal"
      && /unavailable in this execution context/.test(error.message),
  );
  const rows = await client.execute({ sql: "SELECT COUNT(*) AS n FROM workflow_definitions" });
  assert.equal(Number(rows.rows[0]?.n), 0);
});

test("bound delegation services list workflow templates with execution profiles", async () => {
  // Same binding shape the orchestrator composition root installs.
  const services = {
    delegations: {
      listWorkflows: workflowOps.listRimoraWorkflows,
    },
  };
  const workflows = await listTool.execute({}, context(services));
  assert.ok(workflows.length > 0, "seeded workflow templates are listed");

  const bySlug = new Map(workflows.map((workflow) => [workflow.slug, workflow]));
  const standard = bySlug.get("sdlc-seven-phase-workflow");
  assert.ok(standard, "default SDLC template is listed");
  assert.equal(standard.execution, "Kickoff-executable SDLC profile.");
  assert.ok(Array.isArray(standard.nodeKinds) && standard.nodeKinds.length > 0);
  assert.ok(standard.nodeCount > 0);

  const unified = bySlug.get("unified-delegation-otel");
  assert.ok(unified, "unified delegation template is listed");
  assert.match(unified.execution, /^Kickoff-executable; selecting this template/);

  const stored = await client.execute({ sql: "SELECT COUNT(*) AS n FROM workflow_definitions" });
  assert.ok(Number(stored.rows[0]?.n) > 0);
});
