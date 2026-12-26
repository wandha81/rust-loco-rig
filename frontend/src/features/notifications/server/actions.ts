"use server";

import { z } from "zod";
import { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/shared/result";
import { dismissOneNotification, readAllNotifications, readNotification, selectInboxBot } from "../application/inbox";
import { inboxDeps } from "./deps";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.notifications.server.actions");
// `Number.isInteger` is the published gate: anything else is a refusal, never a coercion.
const botId = z.transform((raw: unknown, ctx) => {
  if (typeof raw === "number" && Number.isInteger(raw)) return raw;
  ctx.addIssue({ code: "custom", message: "Unknown bot." });
  return z.NEVER;
});

const notificationId = z.transform((raw: unknown, ctx) => {
  if (typeof raw === "number" && Number.isInteger(raw)) return raw;
  ctx.addIssue({ code: "custom", message: "Unknown notification." });
  return z.NEVER;
});

const noInput = z.transform(() => ({}));

const switchInbox = defineAction({
  access: staffAccess,
  input: botId,
  invalid: "Unknown bot.",
  run: (agentId: number) => selectInboxBot(agentId, inboxDeps),
  revalidate: [["/", "layout"]],
  unexpected(error) {
    log.error("setinboxagent_failed", { error: error });
    return { ok: false, error: "The inbox could not be switched. Please try again." };
  },
});

const markRead = defineAction({
  access: staffAccess,
  input: notificationId,
  invalid: "Unknown notification.",
  run: (id: number) => readNotification(id, inboxDeps),
  revalidate: [["/", "layout"]],
  unexpected(error) {
    log.error("marknotificationread_failed", { error: error });
    return { ok: false, error: "The notification could not be marked read. Please try again." };
  },
});

const markAll = defineAction({
  access: staffAccess,
  input: noInput,
  invalid: "The inbox could not be updated. Please try again.",
  run: () => readAllNotifications(inboxDeps),
  revalidate: data => (data.updated > 0 ? [["/", "layout"]] : []),
  unexpected(error) {
    log.error("markallnotificationsread_failed", { error: error });
    return { ok: false, error: "The inbox could not be updated. Please try again." };
  },
});

const dismiss = defineAction({
  access: staffAccess,
  input: notificationId,
  invalid: "Unknown notification.",
  run: (id: number) => dismissOneNotification(id, inboxDeps),
  revalidate: [["/", "layout"]],
  unexpected(error) {
    log.error("dismissnotification_failed", { error: error });
    return { ok: false, error: "The notification could not be dismissed. Please try again." };
  },
});

/** Switches whose inbox the page and the nav badge show. Bounded to a real bot. */
export async function setInboxAgent(agentId: number): Promise<ActionResult> {
  return switchInbox(agentId);
}

/** Marks one notification read, scoped to the selected bot. */
export async function markNotificationRead(id: number): Promise<ActionResult> {
  return markRead(id);
}

/** Marks this bot's unread rows read, capped at one bounded batch per call. */
export async function markAllNotificationsRead(): Promise<ActionResult<{ updated: number }>> {
  return markAll(undefined);
}

/** Dismisses one notification: it leaves the inbox but the row is kept for the trail. */
export async function dismissNotification(id: number): Promise<ActionResult> {
  return dismiss(id);
}
