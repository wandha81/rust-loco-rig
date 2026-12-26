/** Inbox notification DTOs and category vocabulary (moved from the lib/types hub in WP4 slice 4d). */

import type { RemoteChannel } from "@/shared/remote-execution";

export const NOTIFICATION_CATEGORIES = [
  "status_request",
  "blocked_task",
  "sprint_closed",
  "sprint_overrun",
  "gate_closed",
  "meeting_summon",
  "context_published",
  "delivery_risk",
  "verification_result",
  "approval_request",
  "remote_execution",
  /** A harness tool request is waiting for the workspace operator (M2). */
  "tool_approval",
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_CATEGORY_LABEL: Record<NotificationCategory, string> = {
  status_request: "Status request",
  blocked_task: "Blocked task",
  sprint_closed: "Sprint closed",
  sprint_overrun: "Sprint over-run",
  gate_closed: "Gate closed",
  meeting_summon: "Urgent meeting",
  context_published: "New context",
  delivery_risk: "Delivery risk",
  verification_result: "Verification result",
  approval_request: "Remote approval",
  remote_execution: "Remote execution",
  tool_approval: "Tool approval",
};

/** One row in a bot's inbox, written by a real workspace event. */
export interface NotificationDTO {
  id: number;
  agentId: number;
  category: NotificationCategory;
  title: string;
  body: string;
  href: string;
  projectId: number | null;
  projectCode: string | null;
  createdAt: string;
  readAt: string | null;
  dismissedAt: string | null;
}

export type InboxFilter = "all" | "unread" | "read" | "dismissed";

export interface NotificationLogDTO {
  id: number;
  channel: RemoteChannel;
  recipient: string;
  category: NotificationCategory;
  title: string;
  body: string;
  href: string | null;
  projectId: number | null;
  sourceTable: string | null;
  sourceId: number | null;
  dedupeKey: string;
  status: "sent" | "failed" | "rate_limited";
  error: string | null;
  createdAt: string;
}
