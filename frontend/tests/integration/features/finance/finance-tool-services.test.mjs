import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

/**
 * WP3 slice 3j finance-write binding, end to end at the adapter boundary: the
 * `rimora.finance.*` AI tools no longer import the finance operations from
 * `features/tooling`. They receive them through `context.services.finance`
 * (bound by the orchestrator composition root in production). Unbound
 * contexts fail closed; bound contexts write through the owning feature's
 * application use cases and repository ports. Scratch SQLite DB migrated
 * with the app's own migrations.
 */
const scratch = mkdtempSync(path.join(tmpdir(), "rimora-wp3-finance-tool-"));
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db")}`;
process.env.TOOL_RIMORA_API_ENABLED = "1";
delete process.env.TURSO_DATABASE_URL;

const CFO = 9401;
const PROJECT = 9501;

let client;
let budgetSetTool;
let summaryTool;
let financeOps;

function context(services) {
  return {
    principal: { agentId: CFO, source: "system" },
    requestId: "11111111-2222-4333-8444-555555555561",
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
    sql: "INSERT INTO agents (id, name, title, tier, room, is_owner, rank, is_retired) VALUES (?, 'Money Bot', 'CFO', 'manager', 'office', 0, 'cfo', 0)",
    args: [CFO],
  });
  await client.execute({
    sql: "INSERT INTO projects (id, code, name, start_date, due_date, lead_id) VALUES (?, 'WP3-FIN', 'Finance Tool Project', '2026-01-01', '2026-02-01', ?)",
    args: [PROJECT, CFO],
  });

  const { TOOLS } = await import("@/ai/tools/registry");
  budgetSetTool = TOOLS.find((tool) => tool.name === "rimora.finance.budget_set");
  assert.ok(budgetSetTool, "rimora.finance.budget_set must be registered");
  summaryTool = TOOLS.find((tool) => tool.name === "rimora.finance.summary");
  assert.ok(summaryTool, "rimora.finance.summary must be registered");
  financeOps = await import("@/features/finance/infrastructure/rimora-finance-operations");
});

after(async () => {
  try { await client?.close?.(); } catch { /* already closed */ }
  rmSync(scratch, { recursive: true, force: true });
});

const BUDGET_ARGS = {
  projectId: PROJECT,
  budgetMinor: 100000000,
  ratePerPointMinor: 250000,
  note: "FY26 plan",
};

test("unbound execution context fails closed and writes nothing", async () => {
  await assert.rejects(
    () => budgetSetTool.execute(BUDGET_ARGS, context(null)),
    (error) => error.name === "ToolExecutionError"
      && error.category === "internal"
      && /unavailable in this execution context/.test(error.message),
  );
  const rows = await client.execute({ sql: "SELECT COUNT(*) AS n FROM project_budgets" });
  assert.equal(Number(rows.rows[0]?.n), 0);
});

test("bound finance services set budgets and read summaries through the owning feature", async () => {
  // Same binding shape the orchestrator composition root installs.
  const services = {
    finance: {
      setBudget: financeOps.setRimoraFinanceBudget,
      readSummary: financeOps.readRimoraFinanceSummary,
    },
  };
  const result = await budgetSetTool.execute(BUDGET_ARGS, context(services));
  assert.equal(result.projectId, PROJECT);
  assert.equal(result.budgetMinor, 100000000);
  assert.equal(result.ratePerPointMinor, 250000);
  assert.equal(result.currency, "IDR");

  const stored = await client.execute({
    sql: "SELECT budget_minor, rate_per_point_minor, note FROM project_budgets WHERE project_id = ?",
    args: [PROJECT],
  });
  assert.equal(Number(stored.rows[0]?.budget_minor), 100000000);
  assert.equal(Number(stored.rows[0]?.rate_per_point_minor), 250000);
  assert.equal(stored.rows[0]?.note, "FY26 plan");

  const summary = await summaryTool.execute({}, context(services));
  assert.equal(summary.currency, "IDR");
  assert.ok(summary.budgets.some((row) => row.projectId === PROJECT));
});
