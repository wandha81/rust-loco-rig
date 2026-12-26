import "server-only";
import { asc, gte } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { dressCodeDays } from "@/platform/db/schema/index";
import { ensureSeed } from "./demo-seed";
import type { DressCodeDTO, DressCodeStyle } from "../domain/dress-code";

/** Upcoming dress-code day calendar. Extracted from `lib/data.ts` (WP6 slice 6i). */

const DRESS_STYLES: DressCodeStyle[] = ["standard", "casual", "formal", "team_color"];
const toDressCodeDTO = (row: typeof dressCodeDays.$inferSelect): DressCodeDTO => ({
  date: row.date,
  label: row.label,
  style: DRESS_STYLES.includes(row.style as DressCodeStyle) ? (row.style as DressCodeStyle) : "standard",
});

export async function getDressCodeDays(): Promise<DressCodeDTO[]> {
  await ensureSeed();
  const today = new Date().toISOString().slice(0, 10);
  const rows = await db.select().from(dressCodeDays).where(gte(dressCodeDays.date, today)).orderBy(asc(dressCodeDays.date)).limit(60);
  return rows.map(toDressCodeDTO);
}

