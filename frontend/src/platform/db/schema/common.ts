import { sql } from "drizzle-orm";
import { integer } from "drizzle-orm/sqlite-core";

/** The existing auto-incrementing integer primary key used by tables with numeric IDs. */
export function autoIncrementId() {
  return integer("id").primaryKey({ autoIncrement: true });
}

/**
 * The existing SQLite expression for an integer millisecond timestamp defaulting to now.
 * Use only where the schema already had this exact default; nullable and caller-supplied
 * timestamps intentionally remain table-local.
 */
export function currentTimestampMs(name: string) {
  return integer(name, { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(cast((julianday('now') - 2440587.5) * 86400000 as integer))`);
}
