import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getDatabaseConfig } from "./database-config";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("platform.db.client");
const { url: databaseUrl, authToken } = getDatabaseConfig();
const isLocalFile = databaseUrl.startsWith("file:");

/**
 * How long a local SQLite connection waits for another connection's lock before failing.
 * The libSQL client default is 0, which turns any overlap between the web app, the meeting
 * worker processes and background refreshes into an immediate `SQLITE_BUSY`. Waiting a few
 * seconds lets short write transactions finish instead of surfacing as a user-facing error.
 */
const LOCAL_BUSY_TIMEOUT_MS = 5_000;

const globalForDb = globalThis as typeof globalThis & {
  __rimoraLibsqlClient?: ReturnType<typeof createClient>;
  __rimoraLibsqlReady?: Promise<void>;
};

export const client =
  globalForDb.__rimoraLibsqlClient ??
  createClient({
    url: databaseUrl,
    authToken,
    // Ignored for remote URLs; applied to every local connection the client opens.
    ...(isLocalFile ? { timeout: LOCAL_BUSY_TIMEOUT_MS } : {}),
  });
globalForDb.__rimoraLibsqlClient = client;

/**
 * Put a local database in WAL mode.
 *
 * With the default rollback journal, a reader blocks every writer and a writer blocks every
 * reader, so the app and the separate meeting-worker processes fight over the same file.
 * WAL lets them read and write concurrently. The mode is persisted in the database file, so
 * this is only a best-effort setup step; a failure must not stop the app from starting.
 */
async function prepareLocalDatabase(): Promise<void> {
  if (!isLocalFile) return;
  try {
    await client.execute("PRAGMA journal_mode = WAL");
  } catch (error) {
    log.warn("db_could_not_enable_wal_on_the_local_database_falling_back_t", { error: error instanceof Error ? error.name : error });
  }
}

const clientReady: Promise<void> = globalForDb.__rimoraLibsqlReady ?? prepareLocalDatabase();
globalForDb.__rimoraLibsqlReady = clientReady;

// Make sure WAL (and the busy timeout baked into the client) is in place before the first
// query, so a startup write cannot race the journal-mode change.
await clientReady;

export const db = drizzle({ client });
