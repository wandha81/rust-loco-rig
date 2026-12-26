/** Discord interaction ingress for the legacy approval compatibility boundary. */

import { NextResponse } from "next/server";
import { verifyInteractionSignature, parseCustomId } from "@/features/notifications/infrastructure/channels/discord";
import { decideApproval } from "@/features/approvals/server/store-actions";
import { legacyRemoteApprovalsEnabled } from "@/features/approvals/infrastructure/legacy-compat";
import { readBoundedRequestText, RequestBodyTooLarge } from "@/platform/http/request-body";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("app.api.notify.discord.route");
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 64 * 1024;
const SECURITY_HEADERS = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: SECURITY_HEADERS });
}

export async function POST(req: Request): Promise<Response> {
  if (!legacyRemoteApprovalsEnabled()) return json({ ok: false, error: "not_found" }, 404);
  const signature = req.headers.get("X-Signature-Ed25519") ?? "";
  const timestamp = req.headers.get("X-Signature-Timestamp") ?? "";

  let body: string;
  try {
    body = await readBoundedRequestText(req, MAX_BODY_BYTES);
  } catch (error) {
    if (error instanceof RequestBodyTooLarge) return json({ ok: false, error: "payload too large" }, 413);
    return json({ ok: false, error: "invalid body" }, 400);
  }

  if (!(await verifyInteractionSignature(signature, timestamp, body))) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }

  let payload: any;
  try {
    payload = JSON.parse(body);
  } catch {
    return json({ ok: false, error: "invalid json" }, 400);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return json({ ok: false, error: "invalid interaction" }, 400);
  }
  if (payload.type === 1) return json({ type: 1 });
  if (payload.type !== 3) return json({ ok: true });

  const eventId = typeof payload.id === "string" ? payload.id.slice(0, 200) : "";
  const customId = typeof payload.data?.custom_id === "string" ? payload.data.custom_id.slice(0, 160) : "";
  const discordUserId = typeof payload.member?.user?.id === "string"
    ? payload.member.user.id
    : typeof payload.user?.id === "string" ? payload.user.id : "";
  const parsed = parseCustomId(customId);
  if (!eventId || !discordUserId || !parsed) return json({ ok: true });

  try {
    const result = await decideApproval({
      reference: parsed.reference,
      channel: "discord",
      decision: parsed.kind === "approve" ? "approved" : "rejected",
      principal: { kind: "provider", actorRef: discordUserId },
      eventId: `discord:${eventId}`,
    });
    if (result.kind === "refused") return json({ ok: false, error: "invalid or expired approval" }, 400);
    if (result.kind === "conflict") return json({ ok: false, error: "conflict" }, 409);
    return json({
      type: 7,
      data: { content: result.kind === "duplicate" ? "This decision was already recorded." : parsed.kind === "approve" ? "✅ Approved" : "❌ Rejected" },
    });
  } catch (error) {
    log.error("discord_webhook_failed", { error: error instanceof Error ? error.name : "Error" });
    return json({ ok: false, error: "internal error" }, 500);
  }
}
