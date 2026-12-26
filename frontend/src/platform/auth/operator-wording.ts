/**
 * The user-facing sentence for a failed operator resolution.
 *
 * Kept dependency-free and in its own module so the meeting-caller rule
 * (`src/lib/meeting-caller.ts`) can produce the **same** wording without importing the
 * database-backed resolver.
 */
import type { OperatorResolutionState } from "@/platform/auth/ceo";

export function operatorResolutionError(state: OperatorResolutionState, operation: string): string {
  if (state === "unconfigured") {
    return `No authenticated owner-CEO workspace operator is configured to ${operation}.`;
  }
  return `The authenticated operator is inactive or is no longer linked to the active owner-CEO; sign in again after the owner-CEO account is repaired before you ${operation}.`;
}
