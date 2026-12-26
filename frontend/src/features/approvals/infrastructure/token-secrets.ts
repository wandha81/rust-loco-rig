import { createLogger } from "@/platform/logging/logger";
import { envValue } from "@/platform/config/env";

const log = createLogger("features.approvals.infrastructure.token-secrets");
const TOKEN_SECRET_MIN_LENGTH = 32;
const reportedMissingSecrets = new Set<string>();

/**
 * Token-signing capabilities are disabled unless a stable, sufficiently long secret is
 * configured. The warning names only the setting, never the configured value.
 */
export function getTokenSecret(name: "APPROVAL_TOKEN_SECRET" | "COMMAND_TOKEN_SECRET"): string | null {
  const value = envValue(name);
  if (typeof value === "string" && value.length >= TOKEN_SECRET_MIN_LENGTH) return value;

  if (!reportedMissingSecrets.has(name)) {
    reportedMissingSecrets.add(name);
    log.warn("notifications_is_missing_or_shorter_than_characters_the_rela", { detail: `[notifications] ${name} is missing or shorter than ${TOKEN_SECRET_MIN_LENGTH} characters; the related token capability is disabled.` });
  }
  return null;
}
