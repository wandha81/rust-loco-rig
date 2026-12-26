import "server-only";
import { desc, eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { SHARED_CONTEXT_KEY, parseSharedContext } from "../domain/context";
import { RANK_META, isRank, type Rank } from "@/shared/rank";;
import type { ToolAuthorizationPrincipal } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { assertRimoraApiEnabled, requireRimoraActiveAgent as requireActiveAgent, requireRimoraRanks as requireRanks, isRimoraManagementRank, isRimoraHigherManagementRank } from "@/features/tooling";
import type { ContextCreateInput, ContextUpdateInput, SharedContextUpdateInput } from "../domain/rimora-context-types";

const MANAGEMENT_RANKS: Pick<ReadonlySet<Rank>, "has"> = { has: isRimoraManagementRank };
const HIGHER_MGMT_RANKS: Pick<ReadonlySet<Rank>, "has"> = { has: isRimoraHigherManagementRank };

export async function listRimoraContexts(args: { limit: number; offset: number }, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  const viewerLevel = RANK_META[actor.rank].level;
  const [sharedRow, docs] = await Promise.all([
    db.select({ value: s.assistantSettings.value }).from(s.assistantSettings).where(eq(s.assistantSettings.key, SHARED_CONTEXT_KEY)).limit(1),
    db.select().from(s.contextDocuments).orderBy(desc(s.contextDocuments.updatedAt), desc(s.contextDocuments.id)),
  ]);
  const visible = docs
    .filter((doc) => isRank(doc.audience) && RANK_META[doc.audience].level >= viewerLevel)
    .slice(args.offset, args.offset + args.limit)
    .map((doc) => ({
      id: doc.id,
      title: doc.title,
      audience: doc.audience,
      authorName: doc.authorName,
      body: doc.body.slice(0, 2_000),
      updatedAt: doc.updatedAt.toISOString(),
    }));
  const shared = parseSharedContext(sharedRow[0]?.value);
  return {
    sharedContext: { ...shared, notes: shared.notes.slice(0, 4_000) },
    documents: visible,
  };
}

export async function createRimoraContext(args: ContextCreateInput, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  requireRanks(actor, MANAGEMENT_RANKS, "Only management and leadership bots may publish context documents.");
  if (RANK_META[args.audience].level < RANK_META[actor.rank].level) {
    throw new ToolExecutionError("denied", "A bot cannot publish a context document restricted exclusively above its own rank.");
  }
  const now = new Date();
  const [row] = await db
    .insert(s.contextDocuments)
    .values({ title: args.title, body: args.body, audience: args.audience, authorId: actor.id, authorName: actor.name, updatedAt: now })
    .returning({ id: s.contextDocuments.id });
  return { id: row.id, title: args.title, audience: args.audience };
}

export async function updateRimoraContext(args: ContextUpdateInput, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  requireRanks(actor, MANAGEMENT_RANKS, "Only management and leadership bots may update context documents.");
  const [existing] = await db.select().from(s.contextDocuments).where(eq(s.contextDocuments.id, args.id)).limit(1);
  if (!existing) throw new ToolExecutionError("not_found", "That context document no longer exists.");
  if (isRank(existing.audience) && RANK_META[existing.audience].level < RANK_META[actor.rank].level) {
    throw new ToolExecutionError("denied", "You cannot edit a context document restricted above your rank.");
  }
  const nextAudience = args.audience ?? (existing.audience as Rank);
  if (RANK_META[nextAudience].level < RANK_META[actor.rank].level) {
    throw new ToolExecutionError("denied", "You cannot restrict a context document above your rank.");
  }
  const nextTitle = args.title ?? existing.title;
  const nextBody = args.body ?? existing.body;
  await db
    .update(s.contextDocuments)
    .set({ title: nextTitle, body: nextBody, audience: nextAudience, updatedAt: new Date() })
    .where(eq(s.contextDocuments.id, args.id));
  return { id: args.id, title: nextTitle, audience: nextAudience };
}

export async function deleteRimoraContext(args: { id: number }, principal: ToolAuthorizationPrincipal): Promise<{ id: number; deleted: true }> {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  requireRanks(actor, HIGHER_MGMT_RANKS, "Only higher management (GM and above) may delete context documents.");
  const [existing] = await db.select({ id: s.contextDocuments.id, audience: s.contextDocuments.audience })
    .from(s.contextDocuments).where(eq(s.contextDocuments.id, args.id)).limit(1);
  if (!existing) throw new ToolExecutionError("not_found", "That context document no longer exists.");
  if (isRank(existing.audience) && RANK_META[existing.audience].level < RANK_META[actor.rank].level) {
    throw new ToolExecutionError("denied", "You cannot delete a context document restricted above your rank.");
  }
  await db.delete(s.contextDocuments).where(eq(s.contextDocuments.id, args.id));
  return { id: args.id, deleted: true };
}

export async function updateRimoraSharedContext(args: SharedContextUpdateInput, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  requireRanks(actor, new Set<Rank>(["ceo", "cfo", "cto", "coo", "director"]), "Only C-suite or Director bots may update the shared workspace context.");
  const [existingRow] = await db.select({ value: s.assistantSettings.value })
    .from(s.assistantSettings).where(eq(s.assistantSettings.key, SHARED_CONTEXT_KEY)).limit(1);
  const current = parseSharedContext(existingRow?.value);
  const updatedAt = new Date().toISOString();
  const next = {
    notes: args.notes !== undefined ? args.notes : current.notes,
    includeProjects: args.includeProjects !== undefined ? args.includeProjects : current.includeProjects,
    includeActivity: args.includeActivity !== undefined ? args.includeActivity : current.includeActivity,
    includeMeetings: args.includeMeetings !== undefined ? args.includeMeetings : current.includeMeetings,
    updatedAt,
  };
  const serialized = JSON.stringify(next);
  await db.insert(s.assistantSettings).values({ key: SHARED_CONTEXT_KEY, value: serialized, updatedAt: new Date() })
    .onConflictDoUpdate({ target: s.assistantSettings.key, set: { value: serialized, updatedAt: new Date() } });
  return {
    notesLength: next.notes.length,
    includeProjects: next.includeProjects,
    includeActivity: next.includeActivity,
    includeMeetings: next.includeMeetings,
    updatedAt,
  };
}
