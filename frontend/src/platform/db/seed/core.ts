import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import { db } from "@/platform/db/client";
import { appState } from "@/platform/db/schema/index";

export const DAY = 86_400_000;

let migrations: Promise<void> | null = null;
export async function ensureMigrations(): Promise<void> {
  if (!migrations) {
    migrations = migrate(db, { migrationsFolder: `${process.cwd()}/drizzle` }).then(() => undefined).catch((error) => {
      migrations = null;
      throw error;
    });
  }
  return migrations;
}

export async function isCleanEnterpriseMode(): Promise<boolean> {
  await ensureMigrations();
  const [row] = await db.select({ value: appState.value }).from(appState).where(eq(appState.key, "enterprise-mode")).limit(1);
  return row?.value === "clean";
}


