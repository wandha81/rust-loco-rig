import { NextResponse } from "next/server";
import { readBoundedRequestText, RequestBodyTooLarge } from "@/platform/http/request-body";
import { staffApiAccess } from "@/app/api/helpers/staff-access";
import { getOwnerId } from "@/features/agents/infrastructure/management";
import { CHAT_FEEDBACK_RATE_LIMIT, parseChatFeedbackInput } from "@/features/chat";;
import { recordChatFeedback } from "@/features/chat/infrastructure/chat-feedback";;
import { rateLimitKey, takeRateLimitSlot } from "@/features/identity";

export const dynamic = "force-dynamic";

/** Durable feedback quota keyed by the server-resolved staff principal, never a browser thread key. */
async function allowed(identity: string): Promise<boolean> {
  try {
    return (await takeRateLimitSlot({ scope: "chat-feedback", identity, limit: CHAT_FEEDBACK_RATE_LIMIT })).allowed;
  } catch {
    return false;
  }
}

/** Append one validation event. No GET, no client-supplied identity, no row payload returned. */
export async function POST(req: Request) {
  const gate = await staffApiAccess();
  if (!gate.ok) return gate.response;
  const access = gate.access;
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(await readBoundedRequestText(req, 2048)) as Record<string, unknown>;
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof RequestBodyTooLarge ? "Request too large." : "Invalid request." }, { status: error instanceof RequestBodyTooLarge ? 413 : 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }
  const parsed = parseChatFeedbackInput(body);
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
  if (!(await allowed(rateLimitKey("staff-owner", String(access.mode === "session" ? access.session.userId : "demo"))))) {
    return NextResponse.json({ ok: false, error: "Too much feedback at once. Try again shortly." }, { status: 429 });
  }

  const result = await recordChatFeedback(parsed.data, await getOwnerId());
  if (!result.ok) return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
  return NextResponse.json({ ok: true });
}
