import "server-only";
import { and, asc, count, desc, eq, isNull, max } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agents, chatMessages, chatSessions } from "@/platform/db/schema/index";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import {
  cleanConversationTitle,
  cleanSteerText,
  conversationTitleRejection,
  isSessionKey,
  staffSessionIsVisibleTo,
  STEER_MAX,
  steerRejection,
  titleFromMessage,
  STALE_CONVERSATION_REFUSAL,
  type StaffChatPrincipal,
} from "../domain/session";
import type { ChatSessionDTO } from "../domain/chat-dto";

type SessionRow = typeof chatSessions.$inferSelect;

/**
 * Staff session/message persistence behind the chat application ports.
 *
 * Every operation is scoped to the staff principal: the row must be a staff
 * conversation (`employeeAccountId IS NULL`), belong to the principal owner
 * (null matches null — the deliberate demo/null-owner case), and, when the
 * principal names a bot, belong to that bot. A mismatch is indistinguishable
 * from a missing conversation: reads return null and mutations return the
 * stale-conversation refusal, so another principal's thread is never leaked,
 * adopted or modified. Employee-owned threads stay in
 * `features/employee/infrastructure/chat-sessions.ts` and are never merged here.
 */
function staffScope(principal: StaffChatPrincipal) {
  const conditions = [
    isNull(chatSessions.employeeAccountId),
    principal.ownerId === null ? isNull(chatSessions.ownerId) : eq(chatSessions.ownerId, principal.ownerId),
  ];
  if (principal.agentId !== undefined) conditions.push(eq(chatSessions.agentId, principal.agentId));
  return and(...conditions);
}

function toDTO(row: SessionRow, agentName: string, messageCount = 0, lastActivityAt: Date | null = null): ChatSessionDTO {
  return {
    sessionId: row.sessionId,
    agentId: row.agentId,
    agentName,
    ownerId: row.ownerId,
    title: row.title,
    steer: row.steer,
    archived: row.archivedAt !== null,
    messageCount,
    lastActivityAt: lastActivityAt ? lastActivityAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function agentName(agentId: number): Promise<string> {
  const [row] = await db.select({ name: agents.name }).from(agents).where(eq(agents.id, agentId)).limit(1);
  return row?.name ?? "this bot";
}

/**
 * The sessions of one staff principal, newest activity first, with the message count and last
 * activity joined in. Archived conversations are included and marked, so one list can show both tabs.
 */
export async function listChatSessions(principal: StaffChatPrincipal): Promise<ChatSessionDTO[]> {
  await ensureSeed();
  const rows = await db
    .select({
      session: chatSessions,
      name: agents.name,
      messages: count(chatMessages.id),
      last: max(chatMessages.createdAt),
    })
    .from(chatSessions)
    .innerJoin(agents, eq(agents.id, chatSessions.agentId))
    .leftJoin(chatMessages, and(eq(chatMessages.sessionId, chatSessions.sessionId), eq(chatMessages.agentId, chatSessions.agentId)))
    .where(staffScope(principal))
    .groupBy(chatSessions.id)
    .orderBy(desc(max(chatMessages.createdAt)), desc(chatSessions.updatedAt));

  return rows.map((row) =>
    toDTO(row.session, row.name, Number(row.messages ?? 0), row.last ? new Date(Number(row.last)) : null),
  );
}

/** One staff conversation visible to this principal, or null when it is missing or another principal's. */
export async function getChatSession(principal: StaffChatPrincipal, sessionId: string): Promise<ChatSessionDTO | null> {
  if (!isSessionKey(sessionId)) return null;
  const [row] = await db
    .select({ session: chatSessions, name: agents.name })
    .from(chatSessions)
    .innerJoin(agents, eq(agents.id, chatSessions.agentId))
    .where(and(eq(chatSessions.sessionId, sessionId), staffScope(principal)))
    .limit(1);
  if (!row) return null;
  const [stats] = await db
    .select({ messages: count(chatMessages.id), last: max(chatMessages.createdAt) })
    .from(chatMessages)
    .where(and(eq(chatMessages.sessionId, sessionId), eq(chatMessages.agentId, row.session.agentId)));
  return toDTO(row.session, row.name, Number(stats?.messages ?? 0), stats?.last ? new Date(Number(stats.last)) : null);
}

/**
 * Registers a conversation the first time the browser touches it. This is also how the older
 * thread (written before sessions existed) is adopted: it keeps its key and gets titled from its
 * first message, so it shows up in the list and can be resumed, renamed and archived like any other.
 * An existing key belonging to another owner, another bot, or an employee account is refused
 * (null) rather than adopted.
 */
export async function ensureChatSession(
  principal: StaffChatPrincipal,
  {
    sessionId,
    agentId,
    firstMessage = "",
  }: {
    sessionId: string;
    agentId: number;
    firstMessage?: string;
  },
): Promise<ChatSessionDTO | null> {
  if (!isSessionKey(sessionId)) return null;
  await ensureSeed();

  const existing = await db.select().from(chatSessions).where(eq(chatSessions.sessionId, sessionId)).limit(1);
  if (existing[0]) {
    const row = existing[0];
    if (!staffSessionIsVisibleTo(row, { ownerId: principal.ownerId, agentId })) return null;
    const patch: Partial<typeof chatSessions.$inferInsert> = { updatedAt: new Date() };
    if (!row.title) patch.title = await deriveTitle(sessionId, row.agentId, firstMessage);
    const [updated] = Object.keys(patch).length > 1
      ? await db.update(chatSessions).set(patch).where(eq(chatSessions.id, row.id)).returning()
      : [row];
    const name = await agentName(row.agentId);
    const session = await getChatSession(principal, updated.sessionId);
    return session ?? toDTO(updated, name);
  }

  const title = await deriveTitle(sessionId, agentId, firstMessage);
  const name = await agentName(agentId);
  try {
    const [row] = await db
      .insert(chatSessions)
      .values({ sessionId, agentId, ownerId: principal.ownerId, title })
      .returning();
    return toDTO(row, name);
  } catch {
    // Two tabs opening the same new conversation at once: the loser just reads the winner's row,
    // and only when that row is visible to this principal.
    const again = await db.select().from(chatSessions).where(eq(chatSessions.sessionId, sessionId)).limit(1);
    const row = again[0];
    return row && staffSessionIsVisibleTo(row, { ownerId: principal.ownerId, agentId })
      ? toDTO(row, await agentName(row.agentId))
      : null;
  }
}

/** The title is the first thing the user actually asked, not a generated summary. */
async function deriveTitle(sessionId: string, agentId: number, firstMessage: string): Promise<string> {
  const fallback = `Conversation with ${await agentName(agentId)}`;
  const [row] = await db
    .select({ content: chatMessages.content })
    .from(chatMessages)
    .where(and(eq(chatMessages.sessionId, sessionId), eq(chatMessages.agentId, agentId), eq(chatMessages.role, "user")))
    .orderBy(asc(chatMessages.id))
    .limit(1);
  return titleFromMessage(row?.content ?? firstMessage, fallback);
}

export async function renameChatSession(
  principal: StaffChatPrincipal,
  sessionId: string,
  title: string,
): Promise<{ ok: true; session: ChatSessionDTO } | { ok: false; error: string }> {
  const clean = cleanConversationTitle(title);
  const rejection = conversationTitleRejection(clean);
  if (rejection) return { ok: false, error: rejection };
  const [row] = await db
    .update(chatSessions)
    .set({ title: clean, updatedAt: new Date() })
    .where(and(eq(chatSessions.sessionId, sessionId), staffScope(principal)))
    .returning();
  if (!row) return { ok: false, error: STALE_CONVERSATION_REFUSAL };
  const session = await getChatSession(principal, sessionId);
  return session ? { ok: true, session } : { ok: false, error: STALE_CONVERSATION_REFUSAL };
}

/** Archive, never delete: the row and every message stay, the list just stops showing it. */
export async function setChatSessionArchived(
  principal: StaffChatPrincipal,
  sessionId: string,
  archived: boolean,
): Promise<{ ok: true; session: ChatSessionDTO } | { ok: false; error: string }> {
  const [row] = await db
    .update(chatSessions)
    .set({ archivedAt: archived ? new Date() : null, updatedAt: new Date() })
    .where(and(eq(chatSessions.sessionId, sessionId), staffScope(principal)))
    .returning();
  if (!row) return { ok: false, error: STALE_CONVERSATION_REFUSAL };
  const session = await getChatSession(principal, sessionId);
  return session ? { ok: true, session } : { ok: false, error: STALE_CONVERSATION_REFUSAL };
}

/**
 * Saves "how this conversation should go". An empty string clears it, and because the chat
 * endpoint reads the steer from this row on every message, clearing it applies to the next reply.
 */
export async function setChatSessionSteer(
  principal: StaffChatPrincipal,
  sessionId: string,
  steer: string,
): Promise<{ ok: true; session: ChatSessionDTO } | { ok: false; error: string; field?: string }> {
  const clean = cleanSteerText(steer);
  const rejection = steerRejection(clean, STEER_MAX);
  if (rejection) return { ok: false, error: rejection, field: "steer" };
  const [row] = await db
    .update(chatSessions)
    .set({ steer: clean, updatedAt: new Date() })
    .where(and(eq(chatSessions.sessionId, sessionId), staffScope(principal)))
    .returning();
  if (!row) return { ok: false, error: STALE_CONVERSATION_REFUSAL };
  const session = await getChatSession(principal, sessionId);
  return session ? { ok: true, session } : { ok: false, error: STALE_CONVERSATION_REFUSAL };
}

/** The staff session repository bound to the chat application ports. */
export const staffChatSessionRepository = {
  list: listChatSessions,
  get: getChatSession,
  ensure: ensureChatSession,
  rename: renameChatSession,
  setArchived: setChatSessionArchived,
  setSteer: setChatSessionSteer,
};
