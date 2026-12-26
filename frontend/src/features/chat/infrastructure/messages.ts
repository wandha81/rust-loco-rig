import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { chatMessages } from "@/platform/db/schema/index";

export type ChatMessageRow = typeof chatMessages.$inferSelect;
export type InsertChatMessage = typeof chatMessages.$inferInsert;

export const chatMessageRepository = {
  async listBySession(sessionId: string, agentId: number, limit = 200): Promise<ChatMessageRow[]> {
    return db
      .select()
      .from(chatMessages)
      .where(and(eq(chatMessages.sessionId, sessionId), eq(chatMessages.agentId, agentId)))
      .orderBy(asc(chatMessages.id))
      .limit(limit);
  },

  async listRecentHistory(sessionId: string, agentId: number, limit = 12): Promise<ChatMessageRow[]> {
    const rows = await db
      .select()
      .from(chatMessages)
      .where(and(eq(chatMessages.sessionId, sessionId), eq(chatMessages.agentId, agentId)))
      .orderBy(desc(chatMessages.id))
      .limit(limit);
    return rows.reverse();
  },

  async insertPair(user: InsertChatMessage, assistant: InsertChatMessage): Promise<ChatMessageRow[]> {
    return db.insert(chatMessages).values([user, assistant]).returning();
  },
};
