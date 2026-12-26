import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { employeeWorkstationPreferences } from "@/platform/db/schema/index";
import {
  DEFAULT_SMART_WORKSTATION_PREFERENCES,
  parseSmartWorkstationPreferences,
  type SmartWorkstationPreferences,
} from "@/features/employee/domain/workstation-preferences";

export async function getSmartWorkstationPreferences(accountId: number): Promise<SmartWorkstationPreferences> {
  const [row] = await db.select().from(employeeWorkstationPreferences)
    .where(eq(employeeWorkstationPreferences.employeeAccountId, accountId)).limit(1);
  if (!row) return DEFAULT_SMART_WORKSTATION_PREFERENCES;
  let roomItems = DEFAULT_SMART_WORKSTATION_PREFERENCES.roomItems;
  let legacyDisplayContent: unknown;
  try {
    const parsed = JSON.parse(row.roomItemsJson) as unknown;
    if (Array.isArray(parsed)) roomItems = parsed as SmartWorkstationPreferences["roomItems"];
  } catch {
    // Corrupt legacy data fails closed to the furnished default room.
  }
  try {
    const parsed = JSON.parse(row.displayContentJson) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) legacyDisplayContent = parsed;
  } catch {
    // Corrupt legacy data is ignored; the parser assigns safe per-display defaults.
  }
  const parsed = parseSmartWorkstationPreferences({
    showTasks: row.showTasks,
    showManagement: row.showManagement,
    showEmail: row.showEmail,
    showSwarm: row.showSwarm,
    notificationThreshold: row.notificationThreshold === "urgent" ? "urgent" : "all",
    roomSizeMeters: row.roomSizeMeters >= 5 && row.roomSizeMeters <= 8 ? row.roomSizeMeters : 5,
    fairyCount: row.fairyCount >= 1 && row.fairyCount <= 6 ? row.fairyCount : 3,
    roomTheme: (["mint", "sky", "lilac", "sunset"] as const).includes(row.roomTheme as SmartWorkstationPreferences["roomTheme"])
      ? row.roomTheme as SmartWorkstationPreferences["roomTheme"]
      : "mint",
    roomItems,
    ...(legacyDisplayContent ? { displayContent: legacyDisplayContent } : {}),
  });
  return parsed ?? DEFAULT_SMART_WORKSTATION_PREFERENCES;
}

export async function saveSmartWorkstationPreferences(
  accountId: number,
  value: unknown,
): Promise<SmartWorkstationPreferences | null> {
  const preferences = parseSmartWorkstationPreferences(value);
  if (!preferences) return null;
  const now = new Date();
  const { roomItems, ...columns } = preferences;
  const stored = {
    ...columns,
    roomItemsJson: JSON.stringify(roomItems),
    displayContentJson: "null",
  };
  await db.insert(employeeWorkstationPreferences).values({
    employeeAccountId: accountId,
    ...stored,
    updatedAt: now,
  }).onConflictDoUpdate({
    target: employeeWorkstationPreferences.employeeAccountId,
    set: { ...stored, updatedAt: now },
  });
  return preferences;
}
