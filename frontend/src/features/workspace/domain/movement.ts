/**
 * Ambient movement of the bot avatars in the 3D office view.
 *
 * The value comes from `NEXT_PUBLIC_OFFICE_BOT_MOVEMENT` because the scene runs in the browser and
 * reads it at render time. Next.js inlines `NEXT_PUBLIC_*` values at build time, so a running
 * container does not see a new value until the image is rebuilt.
 *
 * This module is deliberately dependency-free (no database, no `server-only` import) so client
 * components, the pure schedule in `schedule.ts`, and unit tests can all share one parser.
 */

export type OfficeBotMovement = "full" | "calm" | "off";

export interface OfficeBotMovementPreset {
  /** Multiplier for the walking speed. 0 stops every step. */
  walkScale: number;
  /** Minutes between optional wanders. 0 disables the optional walk. */
  wanderPeriodMinutes: number;
  /** True when bots follow the schedule: meals, meetings, and the walk to each of them. */
  scheduleMovement: boolean;
}

export const OFFICE_BOT_MOVEMENT_ENV = "NEXT_PUBLIC_OFFICE_BOT_MOVEMENT";
export const DEFAULT_OFFICE_BOT_MOVEMENT: OfficeBotMovement = "full";

export const OFFICE_BOT_MOVEMENT_PRESETS: Record<OfficeBotMovement, OfficeBotMovementPreset> = {
  // The current behavior: one walk speed, an optional wander every 150 minutes.
  full: { walkScale: 1, wanderPeriodMinutes: 150, scheduleMovement: true },
  // Half speed, and the optional wander arrives half as often.
  calm: { walkScale: 0.5, wanderPeriodMinutes: 300, scheduleMovement: true },
  // A static office: every on-shift bot stays at its desk.
  off: { walkScale: 0, wanderPeriodMinutes: 0, scheduleMovement: false },
};

/**
 * Reads a raw value and returns one of the three presets. An unknown or empty value keeps the
 * current behavior, so a typo cannot freeze the office by accident.
 */
export function parseOfficeBotMovement(value: string | null | undefined): OfficeBotMovement {
  const normalized = (value ?? "").trim().toLowerCase();
  return normalized === "calm" || normalized === "off" ? normalized : DEFAULT_OFFICE_BOT_MOVEMENT;
}

/** The configured preset. Next.js replaces the literal read at build time in client bundles. */
export function officeBotMovement(raw: string | null | undefined): OfficeBotMovement {
  return parseOfficeBotMovement(raw);
}

/** The settings that the schedule and the scene apply for one preset. */
export function officeBotMovementPreset(
  movement: OfficeBotMovement,
): OfficeBotMovementPreset {
  return OFFICE_BOT_MOVEMENT_PRESETS[movement];
}

/** True when the preset keeps the daily schedule and the walk to each activity. */
export function officeBotMovementAllowsSchedule(movement: OfficeBotMovement): boolean {
  return OFFICE_BOT_MOVEMENT_PRESETS[movement].scheduleMovement;
}
