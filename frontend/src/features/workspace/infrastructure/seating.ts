import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agents, assistantSettings } from "@/platform/db/schema/index";
import { ensureSeed } from "./demo-seed";
import type { SeatingRepository } from "../application/seating";
import { defaultOfficeLayout, normalizeOfficeLayout } from "../domain/office-layout";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.workspace.infrastructure.seating");
export const seatingRepository: SeatingRepository = {
  prepare: ensureSeed,
  async loadLayout() {
    const [row] = await db.select({ value: assistantSettings.value }).from(assistantSettings)
      .where(eq(assistantSettings.key, "office_layout")).limit(1);
    if (!row?.value) return defaultOfficeLayout();
    try {
      return normalizeOfficeLayout(JSON.parse(row.value));
    } catch (err) {
      log.error("office_layout_setting_could_not_be_parsed", { error: err });
      return defaultOfficeLayout();
    }
  },
  async saveLayout(value) {
    const updatedAt = new Date();
    await db.insert(assistantSettings).values({ key: "office_layout", value, updatedAt })
      .onConflictDoUpdate({ target: assistantSettings.key, set: { value, updatedAt } });
  },
  transaction(write) {
    return db.transaction(async tx => write({
      async activeStaff() {
        return tx.select({ id: agents.id, room: agents.room, deskIndex: agents.deskIndex, tier: agents.tier, sortOrder: agents.sortOrder })
          .from(agents).where(and(inArray(agents.tier, ["c_level", "management", "employee"]), eq(agents.isRetired, false)))
          .orderBy(asc(agents.sortOrder), asc(agents.id));
      },
      async assign(id, room, deskIndex) {
        await tx.update(agents).set({ room, deskIndex }).where(eq(agents.id, id));
      },
      async saveLayout(value) {
        await tx.insert(assistantSettings).values({ key: "office_layout", value, updatedAt: new Date() })
          .onConflictDoUpdate({ target: assistantSettings.key, set: { value, updatedAt: new Date() } });
      },
    }));
  },
  async activeOccupants(room) {
    return db.select({ id: agents.id, name: agents.name, deskIndex: agents.deskIndex }).from(agents)
      .where(and(eq(agents.room, room), eq(agents.isRetired, false)));
  },
  async activeInRooms(rooms) {
    return db.select({ name: agents.name, room: agents.room }).from(agents)
      .where(and(inArray(agents.room, rooms), eq(agents.isRetired, false)));
  },
};
