import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

/**
 * WP3 slice 3l notification-write binding, end to end at the adapter
 * boundary: the `rimora.notifications.*` AI tools no longer import the
 * notification operations from `features/tooling`. They receive them
 * through `context.services.notifications` (bound by the orchestrator
 * composition root in production). Unbound contexts fail closed; bound
 * contexts stay scoped to the requesting bot's own inbox. Scratch SQLite
 * DB migrated with the app's own migrations.
 */
const scratch = mkdtempSync(path.join(tmpdir(), "rimora-wp3-notification-tool-"));
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db")}`;
process.env.TOOL_RIMORA_API_ENABLED = "1";
delete process.env.TURSO_DATABASE_URL;

const BOT = 9701;
const NOTIFICATION = 9702;

let client;
let listTool;
let ackTool;
let notificationOps;

function context(services) {
  return {
    principal: { agentId: BOT, source: "system" },
    requestId: "11111111-2222-4333-8444-555555555563",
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
    sql: "INSERT INTO agents (id, name, title, tier, room, is_owner, rank, is_retired) VALUES (?, 'Inbox Bot', 'Manager', 'manager', 'office', 0, 'manager', 0)",
    args: [BOT],
  });
  await client.execute({
    sql: "INSERT INTO notifications (id, agent_id, category, title, body, dedupe_key) VALUES (?, ?, 'status_request', 'WP3 probe', 'Notification binding probe', 'wp3-notification-probe')",
    args: [NOTIFICATION, BOT],
  });

  const { TOOLS } = await import("@/ai/tools/registry");
  listTool = TOOLS.find((tool) => tool.name === "rimora.notifications.list");
  assert.ok(listTool, "rimora.notifications.list must be registered");
  ackTool = TOOLS.find((tool) => tool.name === "rimora.notifications.ack");
  assert.ok(ackTool, "rimora.notifications.ack must be registered");
  notificationOps = await import("@/features/notifications/infrastructure/rimora-notification-operations");
});

after(async () => {
  try { await client?.close?.(); } catch { /* already closed */ }
  rmSync(scratch, { recursive: true, force: true });
});

test("unbound execution context fails closed and writes nothing", async () => {
  await assert.rejects(
    () => ackTool.execute({ id: NOTIFICATION, dismiss: false }, context(null)),
    (error) => error.name === "ToolExecutionError"
      && error.category === "internal"
      && /unavailable in this execution context/.test(error.message),
  );
  const rows = await client.execute({
    sql: "SELECT read_at, dismissed_at FROM notifications WHERE id = ?",
    args: [NOTIFICATION],
  });
  assert.equal(rows.rows[0]?.read_at, null);
  assert.equal(rows.rows[0]?.dismissed_at, null);
});

test("bound notification services list and acknowledge the actor's own inbox", async () => {
  // Same binding shape the orchestrator composition root installs.
  const services = {
    notifications: {
      list: notificationOps.listRimoraNotifications,
      acknowledge: notificationOps.acknowledgeRimoraNotification,
    },
  };

  const listed = await listTool.execute({ unreadOnly: true, limit: 10 }, context(services));
  const entry = listed.find((notification) => notification.id === NOTIFICATION);
  assert.ok(entry, "seeded notification appears in the bound unread list");
  assert.equal(entry.title, "WP3 probe");
  assert.equal(entry.readAt, null);

  const acked = await ackTool.execute({ id: NOTIFICATION, dismiss: false }, context(services));
  assert.deepEqual(acked, { id: NOTIFICATION, read: true, dismissed: false });

  const stored = await client.execute({
    sql: "SELECT read_at, dismissed_at FROM notifications WHERE id = ?",
    args: [NOTIFICATION],
  });
  assert.ok(stored.rows[0]?.read_at !== null);
  assert.equal(stored.rows[0]?.dismissed_at, null);

  const unread = await listTool.execute({ unreadOnly: true, limit: 10 }, context(services));
  assert.ok(!unread.some((notification) => notification.id === NOTIFICATION));
});
