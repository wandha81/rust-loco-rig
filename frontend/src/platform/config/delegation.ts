/**
 * Project-delegation configuration reads, following the `trace-spans.ts`
 * pattern: the exact-literal flag and its notification recipients are read
 * here, once, so feature code never reads `process.env` for delegation.
 * Every value defaults off — only the exact literal `"true"` enables a gate.
 * Read per invocation on purpose: the flag must stay observable per request.
 */
export function projectDelegationEnabled(): boolean {
  return process.env.SDLC_PROJECT_DELEGATION_ENABLED === "true";
}

export function projectDelegationNotificationConfig(): {
  enabled: boolean;
  approverEmails: string | undefined;
  approverTelegramChatIds: string | undefined;
} {
  return {
    enabled: process.env.PROJECT_DELEGATION_NOTIFICATIONS_ENABLED === "true",
    approverEmails: process.env.PROJECT_DELEGATION_APPROVER_EMAILS,
    approverTelegramChatIds: process.env.PROJECT_DELEGATION_APPROVER_TELEGRAM_CHAT_IDS,
  };
}
