import "server-only";
import { desc, eq, isNull } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import type { ToolAuthorizationPrincipal } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { assertRimoraApiEnabled, requireRimoraActiveAgent as requireActiveAgent } from "@/features/tooling";
import type { VisitorManageInput } from "../domain/rimora-visitor-types";

export async function listRimoraVisitors(args: { activeOnly: boolean; limit: number }) {
  assertRimoraApiEnabled();
  const base = db.select({
    id: s.visitors.id,
    fullName: s.visitors.fullName,
    company: s.visitors.company,
    purpose: s.visitors.purpose,
    hostId: s.visitors.hostId,
    badgeCode: s.visitors.badgeCode,
    checkedInAt: s.visitors.checkedInAt,
    checkedOutAt: s.visitors.checkedOutAt,
  }).from(s.visitors);
  const filtered = args.activeOnly ? base.where(isNull(s.visitors.checkedOutAt)) : base;
  const rows = await filtered.orderBy(desc(s.visitors.checkedInAt)).limit(args.limit);
  return rows.map((row) => ({
    ...row,
    checkedInAt: row.checkedInAt.toISOString(),
    checkedOutAt: row.checkedOutAt?.toISOString() ?? null,
  }));
}

export async function manageRimoraVisitor(args: VisitorManageInput, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  if (args.action === "check_in") {
    const badgeCode = `V-${String(Date.now()).slice(-6)}`;
    const [row] = await db.insert(s.visitors).values({
      fullName: args.fullName,
      company: args.company,
      purpose: args.purpose,
      hostId: args.hostId ?? actor.id,
      badgeCode,
    }).returning({ id: s.visitors.id });
    return { id: row.id, action: "check_in", badgeCode };
  }
  const [existing] = await db.select({ id: s.visitors.id, checkedOutAt: s.visitors.checkedOutAt })
    .from(s.visitors).where(eq(s.visitors.id, args.id)).limit(1);
  if (!existing) throw new ToolExecutionError("not_found", "That visitor record no longer exists.");
  if (existing.checkedOutAt) throw new ToolExecutionError("conflict", "That visitor is already checked out.");
  await db.update(s.visitors).set({ checkedOutAt: new Date() }).where(eq(s.visitors.id, args.id));
  return { id: args.id, action: "check_out" };
}
