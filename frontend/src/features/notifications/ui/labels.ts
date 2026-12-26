import type { NotificationCategory } from "../domain/inbox-types";

/** Short label used in chips and the guide. */
export const notificationTone: Record<NotificationCategory, "neutral" | "mint" | "lake" | "plum" | "clay" | "sun"> = {
  status_request: "lake",
  blocked_task: "clay",
  sprint_closed: "neutral",
  sprint_overrun: "sun",
  gate_closed: "mint",
  meeting_summon: "plum",
  context_published: "mint",
  delivery_risk: "clay",
  verification_result: "mint",
  approval_request: "sun",
  remote_execution: "sun",
  tool_approval: "sun",
};

/** "3 unread" / "1 unread" / "No unread". */
export function unreadLabel(count: number): string {
  if (count === 0) return "No unread";
  return `${count} unread`;
}

/** "12 Nov, 09:30" for inbox rows; deterministic in UTC so server and client agree. */
export function inboxTimestamp(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
}
