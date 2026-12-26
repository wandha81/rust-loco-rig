import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agents, departments, dressCodeDays } from "@/platform/db/schema/index";
import { ensureDepartmentBackfill } from "./department-backfill";
import { ensureSeed } from "./demo-seed";
import type { SettingsRepository } from "../application/settings";
import { departmentWriter } from "./departments";

export const settingsRepository: SettingsRepository = {
  prepare: ensureSeed,
  async currentDepartments() {
    await ensureDepartmentBackfill();
    const rows = await db.select().from(departments).orderBy(asc(departments.name));
    return rows.map((row) => ({ id: row.id, name: row.name, requiredBots: row.requiredBots }));
  },
  async activeDepartments() {
    const rows = await db.select({ department: agents.department }).from(agents).where(eq(agents.isRetired, false));
    return rows.map((row) => row.department);
  },
  transaction(write) {
    return db.transaction(async (tx) => write(departmentWriter(tx)));
  },
  async upsertDay({ date, label, style }) {
    await db.insert(dressCodeDays).values({ date, label, style, updatedAt: new Date() })
      .onConflictDoUpdate({ target: dressCodeDays.date, set: { label, style, updatedAt: new Date() } });
  },
  async removeDay(date) {
    await db.delete(dressCodeDays).where(eq(dressCodeDays.date, date));
  },
};
