/**
 * Telegram webhook endpoint.
 *
 * Two independent surfaces share this URL:
 *
 *   1. The legacy bounded remote-approval path (`approve:<opaque reference>` and
 *      `reject:<opaque reference>`), enabled only by the exact-literal compatibility flag.
 *      Decisions bind channel/actor and claim provider event IDs durably.
 *   2. The controlled-tool harness (M3). Its buttons carry a compact opaque reference, never a
 *      bearer or an argument. Grammy parses the update and answers the callback; the decision
 *      itself goes through `decideTelegramHarnessCallback`, which maps the numeric `from.id` to
 *      the configured approver, dedupes `update_id` durably and submits through the same
 *      orchestrator compare-and-set as email and the in-app console.
 *
 * The route authenticates the webhook secret before reading the body, bounds the body, and never
 * returns a bot token, a webhook secret, a callback reference or a raw error body.
 */

import { NextResponse } from "next/server";
import { Bot, webhookCallback } from "grammy";
import { validateWebhookSecret, parseCallbackData } from "@/features/notifications/infrastructure/channels/telegram";
import { decideApproval } from "@/features/approvals/server/store-actions";
import { legacyRemoteApprovalsEnabled } from "@/features/approvals/infrastructure/legacy-compat";
import { readBoundedRequestText, RequestBodyTooLarge } from "@/platform/http/request-body";
import { parseTelegramHarnessCallbackData } from "@/features/approvals/server/store-actions";
import { decideTelegramHarnessCallback } from "@/features/approvals/infrastructure/ingress/telegram";
import { recordApprovalChannelEvent } from "@/features/approvals/infrastructure/channel-events";
import { telegramHarnessConfig } from "@/features/approvals/infrastructure/telegram-config";
import { providerFetch } from "@/features/notifications/infrastructure/channels/http";

import { createLogger } from "@/platform/logging/logger";
import { envValue } from "@/platform/config/env";

const log = createLogger("app.api.notify.telegram.route");
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 64 * 1024;
const TELEGRAM_CALLBACK_TIMEOUT_MS = 55_000;

/** A complete fixed identity avoids a getMe round trip on the first webhook; none is a secret. */
const TELEGRAM_BOT_INFO = {
  id: 0,
  is_bot: true,
  first_name: "RASQ-Ai",
  username: "RASQAiBot",
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_guest_queries: false,
  supports_inline_queries: false,
  needs_inline_query_location: false,
  can_connect_to_business: false,
  has_main_web_app: false,
  has_topics_enabled: false,
  allows_users_to_create_topics: false,
  has_topic_sidebar: false,
  can_manage_bots: false,
  supports_join_request_queries: false,
} as const;

async function handleLegacyDecision(input: {
  req: Request;
  body: any;
  query: any;
  parsed: NonNullable<ReturnType<typeof parseCallbackData>>;
  telegramUserId: number;
  eventId: string;
}): Promise<Response> {
  const { req, body, query, parsed, telegramUserId, eventId } = input;
try {
  const result = await decideApproval({
    reference: parsed.reference,
    channel: "telegram",
    decision: parsed.kind === "approve" ? "approved" : "rejected",
    principal: { kind: "provider", actorRef: String(telegramUserId) },
    eventId: eventId.slice(0, 200),
  });
  await recordApprovalChannelEvent({
    channel: "telegram",
    surface: "legacy_remote",
    approvalRequestId: result.kind === "applied" ? result.request.id : null,
    decision: parsed.kind === "approve" ? "approved" : "rejected",
    outcome: result.kind,
    httpStatus: result.kind === "refused" ? 400 : result.kind === "conflict" ? 409 : 200,
    method: "POST",
    path: new URL(req.url).pathname,
    headers: req.headers,
    body: JSON.stringify(body),
    responseStatus: result.kind === "refused" ? 400 : result.kind === "conflict" ? 409 : 200,
    responseHeaders: { "content-type": "application/json" },
    responseBody: JSON.stringify(
      result.kind === "refused"
        ? { ok: false, error: "invalid or expired approval" }
        : result.kind === "conflict"
          ? { ok: false, error: "conflict" }
          : { ok: true },
    ),
  });
  if (result.kind === "refused") {
    return NextResponse.json({ ok: false, error: "invalid or expired approval" }, { status: 400 });
  }
  if (result.kind === "conflict") {
    return NextResponse.json({ ok: false, error: "conflict" }, { status: 409 });
  }
  if (result.kind === "applied") {
    await notifyTelegramUser(telegramUserId, parsed.kind === "approve" ? `✅ Approved: ${result.request.description}` : `❌ Rejected: ${result.request.description}`);
  }

  await providerFetch(
    `https://api.telegram.org/bot${envValue("TELEGRAM_BOT_TOKEN")}/answerCallbackQuery`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        callback_query_id: query.id,
        text: result.kind === "duplicate" ? "Already recorded" : parsed.kind === "approve" ? "Approved" : "Rejected",
        show_alert: true,
      }),
    },
  ).catch(() => undefined);

  return NextResponse.json({ ok: true });
} catch (error) {
  log.error("telegram_legacy_webhook_failed", { error: error instanceof Error ? error.name : "Error" });
  return NextResponse.json({ ok: false, error: "internal error" }, { status: 500 });
}
}

export async function POST(req: Request): Promise<Response> {
  const secret = req.headers.get("X-Telegram-Bot-Api-Secret-Token");
  if (!validateWebhookSecret(secret)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  let body: any;
  let text: string;
  try {
    text = await readBoundedRequestText(req, MAX_BODY_BYTES);
    body = text ? JSON.parse(text) : {};
  } catch (error) {
    if (error instanceof RequestBodyTooLarge) {
      return NextResponse.json({ ok: false, error: "payload too large" }, { status: 413 });
    }
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "invalid update" }, { status: 400 });
  }

  const query = body.callback_query;
  const callbackData = typeof query?.data === "string" ? query.data : "";
  if (parseTelegramHarnessCallbackData(callbackData)) {
    return handleHarnessUpdate(req, text, secret ?? "");
  }

  // Legacy compatibility is default-off. The controlled tool-harness callback above remains
  // independently available and is never enabled by this flag.
  if (!legacyRemoteApprovalsEnabled() || !query || !query.data) {
    return NextResponse.json({ ok: true });
  }

  const parsed = parseCallbackData(query.data);
  if (!parsed) return NextResponse.json({ ok: true });

  const telegramUserId = query.from?.id;
  const updateId = body.update_id;
  const eventId = typeof updateId === "number" || typeof updateId === "string"
    ? `telegram:${updateId}`
    : typeof query.id === "string" ? `telegram:${query.id}` : "";
  if (!Number.isSafeInteger(telegramUserId) || telegramUserId <= 0 || !eventId) {
    return NextResponse.json({ ok: true });
  }

  return handleLegacyDecision({ req, body, query, parsed, telegramUserId, eventId });
}

/**
 * The harness path uses Grammy for update parsing and the callback acknowledgement. The body has
 * already been read and bounded; a fresh Request carries it into the webhook adapter so the
 * adapter can parse it without a second network read.
 */
async function handleHarnessUpdate(req: Request, text: string, secret: string): Promise<Response> {
  const config = telegramHarnessConfig();
  if (!config.ok) {
    // A disabled capability must not produce even an acknowledgement.
    log.warn("telegram_harness_webhook_ignored", { detail: `[telegram-harness] webhook ignored: ${config.reason ?? "not_configured"}` });
    return NextResponse.json({ ok: true });
  }
  const token = envValue("TELEGRAM_BOT_TOKEN") ?? "";
  if (!token) {
    // The ingress would refuse anyway; without a bot token there is no callback to acknowledge.
    return NextResponse.json({ ok: true });
  }

  const bot = new Bot(token, { botInfo: TELEGRAM_BOT_INFO });
  bot.on("callback_query", async (ctx) => {
    const parsed = parseTelegramHarnessCallbackData(ctx.callbackQuery.data);
    if (!parsed) return;
    const result = await decideTelegramHarnessCallback({
      updateId: ctx.update.update_id,
      callbackQueryId: ctx.callbackQuery.id,
      fromId: ctx.callbackQuery.from.id,
      chatId: ctx.callbackQuery.message?.chat.id,
      callbackData: ctx.callbackQuery.data ?? "",
    });
    // Diagnostic capture of the inbound callback. The body is redacted before storage: the
    // callback reference, user/chat ids and the webhook secret never survive it.
    await recordApprovalChannelEvent({
      channel: "telegram",
      surface: "tool_harness",
      toolRequestId: result.kind === "applied" ? result.requestId : null,
      decision: parsed.decision,
      outcome: result.kind === "applied" ? "applied" : result.kind === "duplicate" ? "duplicate" : result.reason,
      method: "POST",
      path: new URL(req.url).pathname,
      headers: req.headers,
      body: JSON.stringify(ctx.update),
      responseStatus: 200,
      responseHeaders: { "content-type": "application/json" },
      responseBody: JSON.stringify({ ok: true, ack: result.kind === "duplicate" ? "Already recorded" : result.ack }),
    });
    if (result.kind === "duplicate") return;
    // An acknowledgement is a notification: it must never change or fail the decision.
    try {
      await withTimeout(
        ctx.api.answerCallbackQuery(
          ctx.callbackQuery.id,
          { text: result.ack.slice(0, 200), show_alert: true },
        ),
        5_000,
      );
    } catch {
      // Ignore: the decision is already durable.
    }
  });

  const handler = webhookCallback(bot, "std/http", {
    secretToken: secret,
    timeoutMilliseconds: TELEGRAM_CALLBACK_TIMEOUT_MS,
    onTimeout: "return",
  });
  const request = new Request(req.url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-telegram-bot-api-secret-token": secret,
    },
    body: text,
  });
  try {
    return await handler(request);
  } catch (error) {
    // Only the error class is logged: a provider error body could echo the bot token.
    log.error("telegram_harness_webhook_failed", { error: error instanceof Error ? error.name : "Error" });
    return NextResponse.json({ ok: false, error: "internal error" }, { status: 500 });
  }
}

async function notifyTelegramUser(chatId: number | undefined, text: string): Promise<void> {
  const token = envValue("TELEGRAM_BOT_TOKEN");
  if (!token || !chatId) return;
  try {
    await providerFetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: "Markdown" }),
    });
  } catch {
    // Notification failure must not affect the webhook response.
  }
}

/** Bound a provider call without threading grammy's AbortSignal type through the route. */
async function withTimeout<T>(action: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("Telegram acknowledgement timed out")), ms);
  });
  try {
    return await Promise.race([action, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
