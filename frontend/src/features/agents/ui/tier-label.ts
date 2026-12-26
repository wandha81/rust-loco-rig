/** Tier display labels (moved from the lib/types hub in WP4 slice 4h). */
import type { Tier } from "../domain/profile";

export const TIER_LABEL: Record<Tier, string> = {
  c_level: "C-level",
  management: "Management",
  employee: "Employee",
  concierge: "Concierge",
  security: "Security",
};
