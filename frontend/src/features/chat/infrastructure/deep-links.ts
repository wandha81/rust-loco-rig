import "server-only";
import { and, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { projects } from "@/platform/db/schema/index";

export const chatDeepLinkRepository = {
  async activeProjectsByCodes(codes: readonly string[]) {
    const normalized = [...new Set(codes.map((code) => code.toUpperCase()))];
    if (!normalized.length) return [];
    const rows = await db
      .select({ id: projects.id, code: projects.code, name: projects.name })
      .from(projects)
      .where(and(isNull(projects.archivedAt), inArray(sql`upper(${projects.code})`, normalized)));
    return rows.map((row) => ({ ...row, archivedAt: null }));
  },
};
