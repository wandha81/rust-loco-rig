import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agents, assistantSettings } from "@/platform/db/schema/index";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import type { DirectiveRepository, RankRepository } from "../application/management";
import { directiveKey } from "../domain/directive";
import { findBotDirective, findBotDirectives, findOwnerId } from "./owner";

export const managementRepository: RankRepository & DirectiveRepository = {
  prepare: ensureSeed,
  async rankTarget(id) {
    const [row] = await db.select({ id: agents.id, name: agents.name, isOwner: agents.isOwner, isRetired: agents.isRetired })
      .from(agents).where(eq(agents.id, id)).limit(1);
    return row;
  },
  async setRank(id, rank) {
    await db.update(agents).set({ rank }).where(eq(agents.id, id));
  },
  async exists(id) {
    const [row] = await db.select({ id: agents.id }).from(agents).where(eq(agents.id, id)).limit(1);
    return Boolean(row);
  },
  async clearDirective(id) {
    await db.delete(assistantSettings).where(eq(assistantSettings.key, directiveKey(id)));
  },
  async setDirective(id, value) {
    await db.insert(assistantSettings).values({ key: directiveKey(id), value, updatedAt: new Date() })
      .onConflictDoUpdate({ target: assistantSettings.key, set: { value, updatedAt: new Date() } });
  },
};

/** The CEO's standing directive for one bot, stored in `assistant_settings`. */
export async function getBotDirective(agentId: number): Promise<string> {
  await ensureSeed();
  return findBotDirective(agentId);
}

/** Every directive, keyed by bot, for the agents console. */
export async function getBotDirectives(): Promise<Record<number, string>> {
  await ensureSeed();
  return findBotDirectives();
}

/** The CEO is the owner of the office, so the CEO bot is the owner of every conversation. */
export async function getOwnerId(): Promise<number | null> {
  await ensureSeed();
  return findOwnerId();
}
