import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { chatSessions } from "@/platform/db/schema/index";

export type ChatSessionRow = typeof chatSessions.$inferSelect;

export const employeeChatSessionRepository = {
  async ensureSession(input: {
    sessionId: string;
    agentId: number;
    accountId: number;
    firstMessage?: string;
  }): Promise<ChatSessionRow | null> {
    const { sessionId, agentId, accountId, firstMessage = "" } = input;
    const existing = await db.select().from(chatSessions).where(eq(chatSessions.sessionId, sessionId)).limit(1);
    if (existing[0]) {
      const row = existing[0];
      // Never adopt a staff thread, and never leak another employee's: bind or refuse.
      if (row.employeeAccountId !== accountId || row.agentId !== agentId || row.ownerId !== null) return null;
      if (!row.title) {
        const title = firstMessage.trim().slice(0, 80) || "Conversation with your assistant";
        const [updated] = await db
          .update(chatSessions)
          .set({ title, updatedAt: new Date() })
          .where(eq(chatSessions.id, row.id))
          .returning();
        return updated ?? row;
      }
      await db.update(chatSessions).set({ updatedAt: new Date() }).where(eq(chatSessions.id, row.id));
      return row;
    }
    const title = firstMessage.trim().slice(0, 80) || "Conversation with your assistant";
    try {
      const [row] = await db
        .insert(chatSessions)
        .values({
          sessionId,
          agentId,
          ownerId: null, // invisible to staff /chats by construction
          employeeAccountId: accountId,
          title,
        })
        .returning();
      return row;
    } catch {
      // Two tabs registering the same new key at once: the loser reads the winner's row.
      const [again] = await db.select().from(chatSessions).where(eq(chatSessions.sessionId, sessionId)).limit(1);
      return again && again.employeeAccountId === accountId ? again : null;
    }
  },
};
