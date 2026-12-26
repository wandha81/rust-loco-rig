import "server-only";
import { randomInt } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agents, visitors } from "@/platform/db/schema/index";
import { createVisitorAccessCredential, issueVisitorAccessCode } from "@/features/identity";
import { ensureSeed } from "./demo-seed";
import { toVisitor, type VisitorDTO } from "@/features/workspace";
import type { VisitorRepository } from "../application/visits";

function badgeCode(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 4; i++) out += alphabet[randomInt(alphabet.length)];
  return `RAD-${out}`;
}

export const visitorRepository: VisitorRepository = {
  async activeHost(id) {
    const [host] = await db.select({ id: agents.id }).from(agents).where(and(eq(agents.id, id), eq(agents.isRetired, false)));
    return host;
  },
  credential: createVisitorAccessCredential,
  async insert({ fullName, company, purpose, gender, hostId }, credential) {
    const [row] = await db.insert(visitors).values({
      fullName,
      company,
      purpose,
      gender,
      hostId,
      badgeCode: badgeCode(),
      accessCode: credential.accessCode,
      accessExpiresAt: credential.accessExpiresAt,
    }).returning();
    return row;
  },
  async checkOut(id) {
    const now = new Date();
    const [row] = await db.update(visitors).set({
      checkedOutAt: now,
      accessCode: null,
      accessExpiresAt: now,
      lastTourAt: null,
    }).where(and(eq(visitors.id, id), isNull(visitors.checkedOutAt))).returning();
    return row;
  },
  reissue: issueVisitorAccessCode,
};

export async function getVisitors(limit = 200): Promise<VisitorDTO[]> {
  await ensureSeed();
  const rows = await db.select().from(visitors).orderBy(desc(visitors.checkedInAt)).limit(limit);
  return rows.map(toVisitor);
}
