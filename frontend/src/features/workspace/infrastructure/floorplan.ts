import { eq } from "drizzle-orm";
import "server-only";
import { db } from "@/platform/db/client";
import { assistantSettings, dressCodeDays } from "@/platform/db/schema/index";
import { defaultOfficeLayout, normalizeOfficeLayout, type DressCodeStyle, type OfficeLayoutConfig } from "@/features/workspace";
import type { DressCodeDTO } from "../domain/dress-code";

const DRESS_STYLES: DressCodeStyle[] = ["standard", "casual", "formal", "team_color"];

export const workspaceFloorplanRepository = {
  async loadLayoutAndDressCode(): Promise<{ officeLayout: OfficeLayoutConfig; dressCode?: DressCodeDTO }> {
    const today = new Date().toISOString().slice(0, 10);
    const [[layoutRow], [dressCodeRow]] = await Promise.all([
      db.select({ value: assistantSettings.value }).from(assistantSettings).where(eq(assistantSettings.key, "office_layout")).limit(1),
      db.select().from(dressCodeDays).where(eq(dressCodeDays.date, today)).limit(1),
    ]);

    let officeLayout: OfficeLayoutConfig = defaultOfficeLayout();
    try {
      if (layoutRow?.value) officeLayout = normalizeOfficeLayout(JSON.parse(layoutRow.value));
    } catch {
      officeLayout = defaultOfficeLayout();
    }

    const dressCode: DressCodeDTO | undefined = dressCodeRow
      ? {
          date: dressCodeRow.date,
          label: dressCodeRow.label,
          style: DRESS_STYLES.includes(dressCodeRow.style as DressCodeStyle) ? (dressCodeRow.style as DressCodeStyle) : "standard",
        }
      : undefined;

    return { officeLayout, dressCode };
  },
};
