import "server-only";

import { createLogger } from "@/platform/logging/logger";

const serverLog = createLogger("features.delegation.infrastructure.operational-log");
/**
 * The one operational-log sink for the delegation feature. Call sites pass a
 * stable context string and the caught error; only the error *name* is ever
 * written — messages are deliberately excluded because driver messages can
 * embed bound parameters (notes, review references) in the log line.
 * User-facing refusals stay the generic messages owned by the callers; this
 * helper only records that it happened.
 */
export function logDelegationError(context: string, error: unknown): void {
  serverLog.error("log", { message: context, error: error instanceof Error ? error.name : "Error" });
}

export function logDelegationWarning(context: string, detail: string): void {
  serverLog.warn("log", { message: context, detail: detail });
}
