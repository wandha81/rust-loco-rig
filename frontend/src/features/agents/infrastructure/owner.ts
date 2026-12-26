import "server-only";
import { eq, like } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agents, assistantSettings } from "@/platform/db/schema/index";
import { DIRECTIVE_PREFIX, directiveKey } from "../domain/directive";

/**
 * Owner/directive lookups behind the agents public API.
 *
 * These are the seed-free cores of the historical `management.ts` helpers: the
 * workspace bootstrap (`instrumentation.ts`) seeds the owner at server start, and
 * `management.ts` keeps the seeded wrappers other callers rely on. Keeping the seed
 * graph out of this module is what lets `features/agents/index.ts` export them
 * without a dependency cycle (seed → lib/types → agents index). Consolidate the
 * wrappers onto these cores when the seed/types cycles are retired (WP6).
 */

/** The CEO is the owner of the office, so the CEO bot is the owner of every conversation. */
export async function findOwnerId(): Promise<number | null> {
  const [row] = await db.select({ id: agents.id }).from(agents).where(eq(agents.isOwner, true)).limit(1);
  return row?.id ?? null;
}

/** The CEO's standing directive for one bot, stored in `assistant_settings`. */
export async function findBotDirective(agentId: number): Promise<string> {
  const [row] = await db
    .select({ value: assistantSettings.value })
    .from(assistantSettings)
    .where(eq(assistantSettings.key, directiveKey(agentId)))
    .limit(1);
  return row?.value ?? "";
}

/** Every directive, keyed by bot, for the agents console. */
export async function findBotDirectives(): Promise<Record<number, string>> {
  const rows = await db
    .select({ key: assistantSettings.key, value: assistantSettings.value })
    .from(assistantSettings)
    .where(like(assistantSettings.key, `${DIRECTIVE_PREFIX}%`));
  const out: Record<number, string> = {};
  for (const row of rows) {
    const id = Number(row.key.slice(DIRECTIVE_PREFIX.length));
    if (Number.isInteger(id) && row.value) out[id] = row.value;
  }
  return out;
}
