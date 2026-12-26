import "server-only";
import { isChannelConfigured, notifyRemote, publicBaseUrl } from "@/features/notifications";
import { gateNotificationCopy, parseGateNotificationRecipients } from "../domain/gate-notification";
import { projectDelegationNotificationConfig } from "@/platform/config/delegation";

export type GateNotificationResult =
  | { status: "disabled" | "not_configured" }
  | { status: "sent" | "partial" | "failed"; attempted: number; sent: number };

/** Inform configured project reviewers; this notice carries no approval capability. */
export async function notifyProjectDelegationGate(input: {
  runId: string;
  projectId: number;
  projectCode: string;
}): Promise<GateNotificationResult> {
  const notificationConfig = projectDelegationNotificationConfig();
  if (!notificationConfig.enabled) return { status: "disabled" };
  const configured = parseGateNotificationRecipients({
    emails: notificationConfig.approverEmails,
    telegramChatIds: notificationConfig.approverTelegramChatIds,
  }).filter((recipient) => isChannelConfigured(recipient.channel));
  if (!configured.length) return { status: "not_configured" };
  const copy = gateNotificationCopy(input.projectCode);
  const path = "/delegations";
  const base = publicBaseUrl();
  const href = base ? new URL(path, base).toString() : path;
  const results = await notifyRemote({
    recipients: configured,
    category: "project_delegation_approval",
    title: copy.title,
    body: copy.body,
    href,
    dedupeKey: `project-delegation:${input.runId}:approval-required:v1`,
    projectId: input.projectId,
    sourceTable: "project_delegation_runs",
  });
  const sent = results.filter((result) => result.ok).length;
  return {
    status: sent === results.length ? "sent" : sent > 0 ? "partial" : "failed",
    attempted: results.length,
    sent,
  };
}
