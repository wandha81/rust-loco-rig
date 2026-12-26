import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/platform/db/client";

/** Verifies that the underlying database connection is alive and responding to queries. */
export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    await db.run(sql`select 1`);
    return true;
  } catch {
    return false;
  }
}
