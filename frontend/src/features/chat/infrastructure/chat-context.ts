import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { assistantSettings, chatMemories } from "@/platform/db/schema/index";
import { MASTER_PROMPT_KEY } from "@/features/agents";
import { DEFAULT_MASTER_PROMPT } from "../application/staff-chat-prompt";;
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import type { ChatTurn } from "@/ai/model/gateway";

export async function getMasterPrompt(): Promise<string> {
  await ensureSeed();
  const [row] = await db.select({ value: assistantSettings.value }).from(assistantSettings).where(eq(assistantSettings.key, MASTER_PROMPT_KEY)).limit(1);
  return row?.value || DEFAULT_MASTER_PROMPT;
}

export async function getConversationMemory(sessionId: string, agentId: number): Promise<string> {
  const [row] = await db.select({ content: chatMemories.content }).from(chatMemories)
    .where(and(eq(chatMemories.sessionId, sessionId), eq(chatMemories.agentId, agentId))).limit(1);
  return row?.content ?? "";
}

/** Deterministically roll aged turns into a small, bounded note without an extra LLM call. */
export async function refreshConversationMemory(sessionId: string, agentId: number, oldTurns: ChatTurn[]): Promise<void> {
  if (!oldTurns.length) return;
  const [row] = await db.select().from(chatMemories)
    .where(and(eq(chatMemories.sessionId, sessionId), eq(chatMemories.agentId, agentId))).limit(1);
  const entries = (row?.content ?? "").split(" | ").filter(Boolean);
  for (const turn of oldTurns) {
    const excerpt = turn.content.replace(/\s+/g, " ").trim().slice(0, 125);
    if (!excerpt) continue;
    const item = `${turn.role === "user" ? "User" : "Assistant"}: ${excerpt}`;
    if (!entries.includes(item)) entries.push(item);
  }
  const content = entries.slice(-10).join(" | ").slice(-1200);
  await db.insert(chatMemories).values({ sessionId, agentId, content, updatedAt: new Date() })
    .onConflictDoUpdate({ target: [chatMemories.sessionId, chatMemories.agentId], set: { content, updatedAt: new Date() } });
}
