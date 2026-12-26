import "server-only";
import { db } from "@/platform/db/client";
import { assistantSettings } from "@/platform/db/schema/index";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import type { DefaultsRepository } from "../application/defaults";

export const defaultsRepository: DefaultsRepository = {
  prepare: ensureSeed,
  async save(key, value) {
    await db.insert(assistantSettings).values({ key, value, updatedAt: new Date() })
      .onConflictDoUpdate({ target: assistantSettings.key, set: { value, updatedAt: new Date() } });
  },
};
