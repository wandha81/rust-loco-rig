import "server-only";
import { desc } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { visitors } from "@/platform/db/schema/index";
import { ensureSeed } from "./demo-seed";
import { toVisitor } from "@/features/workspace";

export type { VisitorLogRecord } from "../domain/visitor";
import type { VisitorLogRecord } from "../domain/visitor";

export async function getVisitorLog(): Promise<VisitorLogRecord[]> {
  await ensureSeed();
  const now = Date.now();
  const rows = await db.select().from(visitors).orderBy(desc(visitors.checkedInAt), desc(visitors.id)).limit(500);
  return rows.map((row) => ({
    visitor: toVisitor(row),
    accessCode: row.checkedOutAt ? null : row.accessCode,
    accessExpiresAt: row.checkedOutAt ? null : row.accessExpiresAt,
    accessExpired: !row.checkedOutAt && row.accessExpiresAt !== null && row.accessExpiresAt.getTime() <= now,
  }));
}
