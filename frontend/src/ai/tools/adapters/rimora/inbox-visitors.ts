import "server-only";
import { defineTool } from "@/ai/tools/define-tool";
import { withAuthorization } from "./authorization";
import { eraseRegisteredTool, type RegisteredTool, type RegisteredToolEntry, type ToolExecutionContext } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import type { VisitorManageInput } from "@/features/workspace";
import { notificationsListInput, notificationsAckInput, visitorsListInput, visitorsManageInput, projectInboxVisitorWire } from "./inbox-visitors-input";

/**
 * Notifications and workspace own the inbox/visitor operations, bound by
 * the orchestrator into the execution context (WP3 slice 3l) — this adapter
 * must not import feature infrastructure. Fail closed when unbound.
 */
function notificationServices(context: ToolExecutionContext) {
  const services = context.services?.notifications;
  if (!services) {
    throw new ToolExecutionError("internal", "Notification operations are unavailable in this execution context.");
  }
  return services;
}

function visitorServices(context: ToolExecutionContext) {
  const services = context.services?.visitors;
  if (!services) {
    throw new ToolExecutionError("internal", "Visitor operations are unavailable in this execution context.");
  }
  return services;
}

const rimoraNotificationsList: RegisteredTool<{ unreadOnly: boolean; limit: number }, Array<{
  id: number;
  category: string;
  title: string;
  body: string;
  projectId: number | null;
  readAt: string | null;
  createdAt: string;
}>> = defineTool({
  name: "rimora.notifications.list",
  version: 1,
  description: "List notifications in the requesting bot's own inbox.",
  capability: "rimora",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: notificationsListInput,
  projectWireSchema: projectInboxVisitorWire,
  async execute(args, context) {
    return await notificationServices(context).list(args, context.principal);
  },
});

const rimoraNotificationsAck: RegisteredTool<{ id: number; dismiss: boolean }, { id: number; read: true; dismissed: boolean }> = defineTool({
  name: "rimora.notifications.ack",
  version: 1,
  description: "Mark one notification in the requesting bot's own inbox as read or dismissed.",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: notificationsAckInput,
  projectWireSchema: projectInboxVisitorWire,
  async execute(args, context) {
    return await notificationServices(context).acknowledge(args, context.principal);
  },
});

const rimoraVisitorsList: RegisteredTool<{ activeOnly: boolean; limit: number }, Array<{
  id: number;
  fullName: string;
  company: string;
  purpose: string;
  hostId: number | null;
  badgeCode: string;
  checkedInAt: string;
  checkedOutAt: string | null;
}>> = defineTool({
  name: "rimora.visitors.list",
  version: 1,
  description: "List workspace visitors (excluding secret tour access codes).",
  capability: "rimora",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: visitorsListInput,
  projectWireSchema: projectInboxVisitorWire,
  async execute(args, context) {
    return await visitorServices(context).list(args);
  },
});

const rimoraVisitorsManage: RegisteredTool<VisitorManageInput, { id: number; action: string; badgeCode?: string }> = defineTool({
  name: "rimora.visitors.manage",
  version: 1,
  description: "Check in or check out a workspace visitor after operator approval.",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: visitorsManageInput,
  projectWireSchema: projectInboxVisitorWire,
  async execute(args, context) {
    return await visitorServices(context).manage(args, context.principal);
  },
});

export const RIMORA_INBOX_VISITOR_TOOLS: readonly RegisteredToolEntry[] = [
  eraseRegisteredTool(withAuthorization(rimoraNotificationsList)),
  eraseRegisteredTool(withAuthorization(rimoraNotificationsAck)),
  eraseRegisteredTool(withAuthorization(rimoraVisitorsList)),
  eraseRegisteredTool(withAuthorization(rimoraVisitorsManage)),
];
