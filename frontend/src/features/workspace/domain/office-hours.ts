/**
 * Working hours of the bot avatars in the 3D office view.
 *
 * By default every bot follows its shift and shows "Off shift" outside it. Operators can let the
 * bots work around the clock by setting `NEXT_PUBLIC_OFFICE_BOT_ALWAYS_ON`. The value is public
 * and Next.js inlines it at build time, so a running container needs a rebuild.
 *
 * This module has no dependencies, so client components, the pure schedule, and unit tests can
 * share one parser.
 */

export const OFFICE_BOT_ALWAYS_ON_ENV = "NEXT_PUBLIC_OFFICE_BOT_ALWAYS_ON";

/** Only `1` or `true` enables the option. Every other value keeps the shift behavior. */
export function parseOfficeBotAlwaysOn(value: string | null | undefined): boolean {
  const normalized = (value ?? "").trim().toLowerCase();
  return normalized === "1" || normalized === "true";
}

/** The configured value. Next.js replaces the literal read at build time in client bundles. */
export function officeBotAlwaysOn(raw: string | null | undefined): boolean {
  return parseOfficeBotAlwaysOn(raw);
}
