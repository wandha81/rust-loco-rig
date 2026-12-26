import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { assistantSettings, contextDocuments } from "@/platform/db/schema/index";
import { agentRosterRepository } from "@/features/agents";
import { CONTEXT_TITLE_MAX, SHARED_CONTEXT_KEY, validateContext } from "../domain/context";
import { resolveCeo } from "@/platform/auth/ceo";
import { notifyContextPublished } from "@/features/notifications";
import type { AgentRosterDTO } from "@/features/agents";
import type { Rank } from "@/shared/rank";
import type { ContextDraft, ContextWorkspace } from "../application/contexts";

export const CONTEXT_TITLE_CAP = CONTEXT_TITLE_MAX;

export const contextRepository = {
  async workspace(): Promise<ContextWorkspace> {
    const [agents, contexts] = await Promise.all([
      agentRosterRepository.listRoster(),
      db.select({ id: contextDocuments.id }).from(contextDocuments).orderBy(asc(contextDocuments.id)),
    ]);
    return { agents, contexts };
  },
  author: (workspace: ContextWorkspace) => resolveCeo(workspace.agents as AgentRosterDTO[]),
  validate: (input: ContextDraft) => validateContext(input),
  async insert(input: ContextDraft & { authorId: number | null; authorName: string; updatedAt: Date }): Promise<number> {
    const [row] = await db
      .insert(contextDocuments)
      .values({
        title: input.title,
        body: input.body,
        audience: input.audience as Rank,
        authorId: input.authorId,
        authorName: input.authorName,
        updatedAt: input.updatedAt,
      })
      .returning({ id: contextDocuments.id });
    return row.id;
  },
  async update(id: number, input: ContextDraft & { updatedAt: Date }): Promise<void> {
    await db
      .update(contextDocuments)
      .set({ title: input.title, body: input.body, audience: input.audience as Rank, updatedAt: input.updatedAt })
      .where(eq(contextDocuments.id, id));
  },
  notify: (workspace: ContextWorkspace, event: { contextId: number; title: string; audience: string }) =>
    notifyContextPublished({ agents: workspace.agents as AgentRosterDTO[] }, { ...event, audience: event.audience as Rank }),
  async remove(id: number): Promise<void> {
    await db.delete(contextDocuments).where(eq(contextDocuments.id, id));
  },
  async saveShared(value: string): Promise<void> {
    await db
      .insert(assistantSettings)
      .values({ key: SHARED_CONTEXT_KEY, value })
      .onConflictDoUpdate({ target: assistantSettings.key, set: { value } });
  },
};
