/** WhatsApp Cloud API ingress for the legacy approval compatibility boundary. */

import { NextResponse } from "next/server";
import { validateWebhookSignature, validateWebhookToken } from "@/features/notifications/infrastructure/channels/whatsapp";
import { decideApproval } from "@/features/approvals/server/store-actions";
import { legacyRemoteApprovalsEnabled } from "@/features/approvals/infrastructure/legacy-compat";
import { readBoundedRequestText, RequestBodyTooLarge } from "@/platform/http/request-body";
import { providerFetch } from "@/features/notifications/infrastructure/channels/http";

import { createLogger } from "@/platform/logging/logger";
import { envValue } from "@/platform/config/env";

const log = createLogger("app.api.notify.whatsapp.route");
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 64 * 1024;
const SECURITY_HEADERS = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: SECURITY_HEADERS });
}

export async function GET(req: Request): Promise<Response> {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");
  if (mode !== "subscribe" || !token || challenge === null || challenge.length > 256 || !validateWebhookToken(token)) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }
  return new NextResponse(challenge, { status: 200, headers: { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8" } });
}

export async function POST(req: Request): Promise<Response> {
  let body: string;
  try {
    body = await readBoundedRequestText(req, MAX_BODY_BYTES);
  } catch (error) {
    if (error instanceof RequestBodyTooLarge) return json({ ok: false, error: "payload too large" }, 413);
    return json({ ok: false, error: "invalid body" }, 400);
  }
  if (!validateWebhookSignature(req.headers.get("X-Hub-Signature-256"), body)) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }

  let payload: any;
  try {
    payload = JSON.parse(body);
  } catch {
    return json({ ok: false, error: "invalid json" }, 400);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return json({ ok: false, error: "invalid payload" }, 400);
  }
  if (!legacyRemoteApprovalsEnabled()) return json({ ok: true });

  const entry = payload.entry?.[0];
  const change = entry?.changes?.[0];
  const messages = change?.value?.messages;
  if (!Array.isArray(messages)) return json({ ok: true });

  for (const message of messages.slice(0, 50)) {
    if (message?.type !== "text" || typeof message.text?.body !== "string" || typeof message.from !== "string") continue;
    const text = message.text.body.trim().slice(0, 1_000);
    const match = /^\/(approve|reject)\s+([A-Za-z0-9_-]{32,80})$/.exec(text);
    const eventId = typeof message.id === "string" ? message.id.slice(0, 200) : "";
    if (!match || !eventId) continue;

    try {
      const result = await decideApproval({
        reference: match[2],
        channel: "whatsapp",
        decision: match[1] === "approve" ? "approved" : "rejected",
        principal: { kind: "provider", actorRef: message.from },
        eventId: `whatsapp:${eventId}`,
      });
      if (result.kind === "refused") {
        await sendWhatsAppMessage(message.from, "❌ Invalid or expired approval reference.");
      } else if (result.kind === "conflict") {
        await sendWhatsAppMessage(message.from, "This request was already decided.");
      } else if (result.kind === "applied") {
        await sendWhatsAppMessage(message.from, match[1] === "approve" ? `✅ Approved: ${result.request.description}` : `❌ Rejected: ${result.request.description}`);
      }
    } catch (error) {
      log.error("whatsapp_webhook_failed", { error: error instanceof Error ? error.name : "Error" });
    }
  }

  return json({ ok: true });
}

async function sendWhatsAppMessage(to: string, text: string): Promise<void> {
  const token = envValue("WHATSAPP_TOKEN");
  const phoneNumberId = envValue("WHATSAPP_PHONE_NUMBER_ID");
  if (!token || !phoneNumberId) return;
  try {
    await providerFetch(`https://graph.facebook.com/v18.0/${phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body: text.slice(0, 1_000) } }),
    });
  } catch {
    // Notification failure must not affect the webhook response.
  }
}
