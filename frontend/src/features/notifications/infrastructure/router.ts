/**
 * Remote notification router.
 *
 * Fans out a notification to all enabled channels, dedupes on
 * `(channel, dedupeKey)`, and swallows per-channel errors so the triggering
 * action never fails because a channel is down.
 *
 * Every sent attempt is recorded in `notification_log` for auditability.
 */

import {db} from "@/platform/db/client";
import { notificationDeliveries, notificationLog } from "@/platform/db/schema/index";
import { and, eq, lte } from "drizzle-orm";
import { createHash } from "node:crypto";
import { redactProviderError } from "./channels/http";
import { withSqliteBusyRetry } from "@/platform/db/retry-sqlite";
import { send as telegramSend, config as telegramConfig } from "./channels/telegram";
import { send as discordSend, config as discordConfig } from "./channels/discord";
import { send as whatsappSend, config as whatsappConfig } from "./channels/whatsapp";
import { send as emailSend, config as emailConfig } from "./channels/email";
import type { ChannelMessage, ChannelSendResult } from "./channels/base";
import type { RemoteChannel } from "@/shared/remote-execution";

const CHANNELS: Record<RemoteChannel, { send: typeof telegramSend; config: { enabled: boolean } }> = {
  telegram: { send: telegramSend, config: telegramConfig },
  discord: { send: discordSend, config: discordConfig },
  whatsapp: { send: whatsappSend, config: whatsappConfig },
  email: { send: emailSend, config: emailConfig },
};

export interface NotificationSendInput {
  channel: RemoteChannel;
  recipient: string;
  category: string;
  title: string;
  body: string;
  href?: string;
  actions?: { approve: string; reject: string };
  dedupeKey: string;
  projectId?: number | null;
  sourceTable?: string | null;
  sourceId?: number | null;
}

export interface NotificationSendResult {
  channel: RemoteChannel;
  recipient: string;
  ok: boolean;
  error?: string;
}

const DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000;
const DELIVERY_LEASE_MS = 5 * 60 * 1000;
const digest = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

/** Reserve one recipient-specific delivery. A recent success is the only duplicate condition. */
async function reserveDelivery(channel: RemoteChannel, recipient: string, dedupeKey: string) {
  const recipientHash = digest(recipient.trim().toLowerCase());
  const eventHash = digest(dedupeKey);
  const now = new Date();
  const insert = () => db.insert(notificationDeliveries).values({
    channel, recipientHash, eventHash, status: "pending", attempts: 1, createdAt: now, updatedAt: now,
  }).onConflictDoNothing().returning({ id: notificationDeliveries.id, attempts: notificationDeliveries.attempts });
  const [inserted] = await withSqliteBusyRetry(insert);
  if (inserted) return { kind: "claimed" as const, attempts: inserted.attempts };
  const [existing] = await db.select().from(notificationDeliveries).where(and(
    eq(notificationDeliveries.channel, channel), eq(notificationDeliveries.recipientHash, recipientHash), eq(notificationDeliveries.eventHash, eventHash),
  )).limit(1);
  if (!existing || existing.nextAttemptAt > now) return "busy" as const;
  if (existing.status === "sent" && now.getTime() - existing.updatedAt.getTime() < DEDUPE_WINDOW_MS) return "duplicate" as const;
  if (existing.status === "pending" && now.getTime() - existing.updatedAt.getTime() < DELIVERY_LEASE_MS) return "busy" as const;
  const [claimed] = await withSqliteBusyRetry(() => db.update(notificationDeliveries).set({
    status: "pending", attempts: existing.attempts + 1, nextAttemptAt: now, updatedAt: now, lastError: null,
  }).where(and(
    eq(notificationDeliveries.id, existing.id),
    eq(notificationDeliveries.status, existing.status),
    existing.status === "pending" ? lte(notificationDeliveries.updatedAt, new Date(now.getTime() - DELIVERY_LEASE_MS)) : lte(notificationDeliveries.nextAttemptAt, now),
  )).returning({ id: notificationDeliveries.id, attempts: notificationDeliveries.attempts }));
  return claimed ? { kind: "claimed" as const, attempts: claimed.attempts } : "busy" as const;
}

async function settleDelivery(input: { channel: RemoteChannel; recipient: string; dedupeKey: string; attempts: number; ok: boolean; error?: string }) {
  const now = new Date();
  const [current] = await db.select().from(notificationDeliveries).where(and(
    eq(notificationDeliveries.channel, input.channel),
    eq(notificationDeliveries.recipientHash, digest(input.recipient.trim().toLowerCase())),
    eq(notificationDeliveries.eventHash, digest(input.dedupeKey)),
  )).limit(1);
  if (!current) return;
  const delay = Math.min(15 * 60_000, 5_000 * 2 ** Math.min(6, input.attempts - 1));
  await withSqliteBusyRetry(() => db.update(notificationDeliveries).set({
    status: input.ok ? "sent" : "failed",
    nextAttemptAt: new Date(now.getTime() + (input.ok ? 0 : delay)),
    lastError: input.ok ? null : redactProviderError(input.channel, input.error ?? "delivery failed").slice(0, 300),
    updatedAt: now,
  }).where(and(eq(notificationDeliveries.id, current.id), eq(notificationDeliveries.status, "pending"), eq(notificationDeliveries.attempts, input.attempts))));
}

/** Append-only audit attempt; raw provider response bodies are never accepted. */
async function logSend(input: NotificationSendInput & { status: "sent" | "failed"; error?: string | null }): Promise<void> {
  await withSqliteBusyRetry(() => db.insert(notificationLog).values({
    channel: input.channel, recipient: input.recipient, category: input.category,
    title: input.title.slice(0, 300), body: input.body.slice(0, 8000), href: input.href ?? null,
    projectId: input.projectId ?? null, sourceTable: input.sourceTable ?? null, sourceId: input.sourceId ?? null,
    dedupeKey: `${input.channel}:${input.dedupeKey}`, status: input.status,
    error: input.error ? redactProviderError(input.channel, input.error) : null,
  }));
}

/**
 * Send a notification to a single channel. Errors are caught and logged;
 * the caller never sees a thrown exception.
 */
async function sendToChannel(input: NotificationSendInput, reservation: { kind: "claimed"; attempts: number }): Promise<NotificationSendResult> {
  const adapter = CHANNELS[input.channel];
  if (!adapter || !adapter.config.enabled) {
    await logSend({ ...input, status: "failed", error: `${input.channel} channel is disabled` }).catch(() => undefined);
    await settleDelivery({ ...input, attempts: reservation.attempts, ok: false, error: "channel disabled" });
    return { channel: input.channel, recipient: input.recipient, ok: false, error: "channel disabled" };
  }

  const message: ChannelMessage = {
    title: input.title,
    body: input.body,
    href: input.href,
    actions: input.actions,
  };

  let result: ChannelSendResult;
  try {
    result = await adapter.send(input.recipient, message);
  } catch (error) {
    result = { ok: false, error: redactProviderError(input.channel, error) };
  }

  await logSend({
    ...input,
    status: result.ok ? "sent" : "failed",
    error: result.error ?? null,
  }).catch(() => undefined);
  await settleDelivery({ ...input, attempts: reservation.attempts, ok: result.ok, error: result.error }).catch(() => undefined);

  return {
    channel: input.channel,
    recipient: input.recipient,
    ok: result.ok,
    error: result.error,
  };
}

/**
 * Fan out a notification to all enabled channels. Returns per-channel results.
 * A failed channel never throws; it is logged and the caller continues.
 */
export async function notifyRemote(input: {
  recipients: { channel: RemoteChannel; ref: string }[];
  category: string;
  title: string;
  body: string;
  href?: string;
  actions?: { approve: string; reject: string };
  dedupeKey: string;
  projectId?: number | null;
  sourceTable?: string | null;
  sourceId?: number | null;
}): Promise<NotificationSendResult[]> {
  const results: NotificationSendResult[] = [];

  for (const recipient of input.recipients) {
    // Dedupe check per channel
    const reservation = await reserveDelivery(recipient.channel, recipient.ref, input.dedupeKey);
    if (reservation === "duplicate") {
      results.push({
        channel: recipient.channel,
        recipient: recipient.ref,
        ok: true,
        error: undefined,
      });
      continue;
    }

    if (reservation === "busy") {
      results.push({ channel: recipient.channel, recipient: recipient.ref, ok: false, error: "delivery in progress or retry scheduled" });
      continue;
    }
    const result = await sendToChannel({
      channel: recipient.channel,
      recipient: recipient.ref,
      category: input.category,
      title: input.title,
      body: input.body,
      href: input.href,
      actions: input.actions,
      dedupeKey: input.dedupeKey,
      projectId: input.projectId,
      sourceTable: input.sourceTable,
      sourceId: input.sourceId,
    }, reservation);
    results.push(result);
  }

  return results;
}

/**
 * Check whether a channel is configured and enabled.
 */
export function isChannelConfigured(channel: RemoteChannel): boolean {
  return CHANNELS[channel]?.config.enabled ?? false;
}

/** All configured channels. */
export function configuredChannels(): RemoteChannel[] {
  return Object.keys(CHANNELS).filter((c) => CHANNELS[c as RemoteChannel].config.enabled) as RemoteChannel[];
}
