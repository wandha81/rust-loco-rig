import type { ActionResult } from "@/shared/result";

export interface InboxDeps {
  /** Bounded to a live, non-retired bot. */
  saveAgent(agentId: number): Promise<boolean>;
  /** The cookie-held bot view, falling back to the workspace owner. */
  selectedBot(): Promise<number | null>;
  markRead(id: number, bot: number): Promise<void>;
  /** This bot's unread, undismissed ids, already capped by the existing helper. */
  unreadIds(bot: number): Promise<number[]>;
  markReadBatch(ids: number[]): Promise<void>;
  dismiss(id: number, bot: number): Promise<void>;
}

export const RETIRED_BOT_REFUSAL = "That bot is no longer on the roster.";
export const NO_BOT_REFUSAL = "No inbox is selected.";

/** Switches which bot's inbox the page and the nav badge show. The lens, never the actor. */
export async function selectInboxBot(agentId: number, deps: InboxDeps): Promise<ActionResult> {
  const saved = await deps.saveAgent(agentId);
  if (!saved) return { ok: false, error: RETIRED_BOT_REFUSAL };
  return { ok: true, data: null };
}

/** Marks one notification read, scoped to the selected bot. A row of another bot is a no-op. */
export async function readNotification(id: number, deps: InboxDeps): Promise<ActionResult> {
  const bot = await deps.selectedBot();
  if (bot === null) return { ok: false, error: NO_BOT_REFUSAL };
  await deps.markRead(id, bot);
  return { ok: true, data: null };
}

/** Marks this bot's unread rows read in one bounded batch; nothing unread means nothing to do. */
export async function readAllNotifications(deps: InboxDeps): Promise<ActionResult<{ updated: number }>> {
  const bot = await deps.selectedBot();
  if (bot === null) return { ok: false, error: NO_BOT_REFUSAL };
  const ids = await deps.unreadIds(bot);
  if (!ids.length) return { ok: true, data: { updated: 0 } };
  await deps.markReadBatch(ids);
  return { ok: true, data: { updated: ids.length } };
}

/** Dismisses one notification: it leaves the inbox but the row is kept for the trail. */
export async function dismissOneNotification(id: number, deps: InboxDeps): Promise<ActionResult> {
  const bot = await deps.selectedBot();
  if (bot === null) return { ok: false, error: NO_BOT_REFUSAL };
  await deps.dismiss(id, bot);
  return { ok: true, data: null };
}
