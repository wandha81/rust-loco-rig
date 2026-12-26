import "server-only";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import { getDatabaseConfig } from "@/platform/db/database-config";

const MIGRATIONS_TABLE = "__drizzle_migrations";
const REQUIRED_TABLES = ["auth_users", "projects"] as const;

/** Read-only check that applied migration names and essential workspace tables are present. */
export async function checkDatabaseReadiness(): Promise<boolean> {
  let probe: ReturnType<typeof createClient> | undefined;
  try {
    const migrationsRoot = path.join(process.cwd(), "drizzle");
    const expected = readdirSync(/*turbopackIgnore: true*/ migrationsRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(/*turbopackIgnore: true*/ path.join(migrationsRoot, entry.name, "migration.sql")))
      .map((entry) => entry.name)
      .sort();
    if (expected.length === 0) return false;

    const { url, authToken } = getDatabaseConfig();
    // libsql's local client creates a missing file when opened. Avoid even that side effect in a
    // readiness probe: a missing local DB is simply not ready.
    if (url.startsWith("file:")) {
      const rawPath = decodeURIComponent(url.slice("file:".length));
      const filename = path.resolve(process.cwd(), rawPath);
      if (!existsSync(filename)) return false;
    }

    probe = createClient({ url, authToken });
    const tx = await probe.transaction("read");
    try {
      // drizzle-orm 1.0.0-rc.5 libsql migrator uses __drizzle_migrations. In this
      // version, migration names are directory names; there is no _journal.json.
      const appliedResult = await tx.execute(`SELECT name FROM ${MIGRATIONS_TABLE} ORDER BY id`);
      const applied = appliedResult.rows.map((row) => typeof row.name === "string" ? row.name : "");
      if (applied.length !== expected.length || applied.some((name, index) => name !== expected[index])) return false;

      const tablesResult = await tx.execute({
        sql: "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (?, ?)",
        args: [...REQUIRED_TABLES],
      });
      const present = new Set(tablesResult.rows.map((row) => String(row.name)));
      return REQUIRED_TABLES.every((table) => present.has(table));
    } finally {
      tx.close();
    }
  } catch {
    // Readiness is intentionally a bounded boolean contract; driver, SQL and filesystem details
    // remain server-side and are never returned by the public endpoint.
    return false;
  } finally {
    probe?.close();
  }
}
