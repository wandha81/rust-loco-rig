import "server-only";
import { and, desc, eq, isNull } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import type { ToolAuthorizationPrincipal } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { assertRimoraApiEnabled, requireRimoraActiveAgent as requireActiveAgent } from "@/features/tooling";

export async function listRimoraNotifications(args: { unreadOnly: boolean; limit: number }, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  const filter = args.unreadOnly
    ? and(eq(s.notifications.agentId, actor.id), isNull(s.notifications.dismissedAt), isNull(s.notifications.readAt))
    : and(eq(s.notifications.agentId, actor.id), isNull(s.notifications.dismissedAt));
  const rows = await db
    .select()
    .from(s.notifications)
    .where(filter)
    .orderBy(desc(s.notifications.createdAt))
    .limit(args.limit);
  return rows.map((row) => ({
    id: row.id,
    category: row.category,
    title: row.title,
    body: row.body,
    projectId: row.projectId,
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function acknowledgeRimoraNotification(args: { id: number; dismiss: boolean }, principal: ToolAuthorizationPrincipal): Promise<{ id: number; read: true; dismissed: boolean }> {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  const [existing] = await db.select({ id: s.notifications.id })
    .from(s.notifications)
    .where(and(eq(s.notifications.id, args.id), eq(s.notifications.agentId, actor.id)))
    .limit(1);
  if (!existing) throw new ToolExecutionError("not_found", "Notification not found in this bot's inbox.");
  const now = new Date();
  await db.update(s.notifications).set({
    readAt: now,
    ...(args.dismiss ? { dismissedAt: now } : {}),
  }).where(and(eq(s.notifications.id, args.id), eq(s.notifications.agentId, actor.id)));
  return { id: args.id, read: true, dismissed: args.dismiss };
}
