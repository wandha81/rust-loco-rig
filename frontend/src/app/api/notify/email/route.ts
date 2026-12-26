/** Legacy email approval/execution compatibility route. GET is review-only; POST confirms. */

import { NextResponse } from "next/server";
import { getSession } from "@/features/identity";
import { decideApproval, getApprovalRequest } from "@/features/approvals/server/store-actions";
import { getExecutionJob, executeRemoteJob } from "@/app/api/notify/remote-execution";
import { legacyRemoteApprovalsEnabled, sha256Hex } from "@/features/approvals/infrastructure/legacy-compat";
import { readBoundedRequestText, RequestBodyTooLarge } from "@/platform/http/request-body";
import { issueToolCsrfToken, verifyToolCsrfToken } from "@/platform/http/csrf";
import { recordApprovalChannelEvent } from "@/features/approvals/infrastructure/channel-events";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("app.api.notify.email.route");
export const dynamic = "force-dynamic";

const MAX_TOKEN_LENGTH = 512;
const MAX_BODY_BYTES = 4 * 1024;
const SECURITY_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: SECURITY_HEADERS });
}

function disabled(): NextResponse {
  return json({ ok: false, error: "not_found" }, 404);
}

function validToken(value: unknown): value is string {
  return typeof value === "string" && value.length >= 64 && value.length <= MAX_TOKEN_LENGTH;
}

export async function GET(req: Request): Promise<Response> {
  if (!legacyRemoteApprovalsEnabled()) return disabled();
  const { searchParams } = new URL(req.url);
  const token = searchParams.get("token");
  const kind = searchParams.get("kind");
  if (!validToken(token)) return json({ ok: false, error: "unauthorized" }, 401);
  if (kind !== "approve" && kind !== "reject" && kind !== "execute") {
    return json({ ok: false, error: "missing action kind" }, 400);
  }

  try {
    if (kind === "execute") {
      const job = await getExecutionJob(token);
      if (!job) return json({ ok: false, error: "unauthorized" }, 401);
      return json({
        ok: true,
        reviewOnly: true,
        kind,
        request: {
          id: job.id,
          action: job.action,
          status: job.status,
          expiresAt: job.expiresAt,
        },
        csrfToken: issueToolCsrfToken(),
      });
    }

    const request = await getApprovalRequest(token);
    if (!request) return json({ ok: false, error: "unauthorized" }, 401);
    return json({
      ok: true,
      reviewOnly: true,
      kind,
      request: {
        id: request.id,
        action: request.action,
        description: request.description.slice(0, 500),
        status: request.status,
        channel: request.channel,
        expiresAt: request.expiresAt,
      },
      csrfToken: issueToolCsrfToken(),
    });
  } catch (error) {
    log.error("email_review_failed", { error: error instanceof Error ? error.name : "Error" });
    return json({ ok: false, error: "internal error" }, 500);
  }
}

async function readEmailConfirmation(req: Request) {
if (!legacyRemoteApprovalsEnabled()) return disabled();
const csrf = req.headers.get("x-csrf-token");
if (!csrf || !verifyToolCsrfToken(csrf)) return json({ ok: false, error: "invalid csrf" }, 403);

const session = await getSession().catch(() => null);
if (!session) return json({ ok: false, error: "unauthenticated" }, 401);

let text: string;
try {
  text = await readBoundedRequestText(req, MAX_BODY_BYTES);
} catch (error) {
  if (error instanceof RequestBodyTooLarge) return json({ ok: false, error: "payload too large" }, 413);
  return json({ ok: false, error: "invalid body" }, 400);
}

let body: unknown;
try {
  body = JSON.parse(text);
} catch {
  return json({ ok: false, error: "invalid json" }, 400);
}
if (!body || typeof body !== "object" || Array.isArray(body)) {
  return json({ ok: false, error: "invalid body" }, 400);
}
const input = body as Record<string, unknown>;
const token = input.token;
const kind = input.kind;
if (!validToken(token)) return json({ ok: false, error: "unauthorized" }, 401);
if (kind !== "approve" && kind !== "reject" && kind !== "execute") {
  return json({ ok: false, error: "missing action kind" }, 400);
}
  return { session, text, csrf, token, kind };
}

export async function POST(req: Request): Promise<Response> {
  const parsed = await readEmailConfirmation(req);
  if (parsed instanceof Response) return parsed;
  const { session, text, csrf, token, kind } = parsed;
  const eventId = `email:${kind}:${sha256Hex(`${csrf}:${token}`)}`;
  const principal = { kind: "session" as const, actorId: session.agent.id, actorName: session.agent.name };
  try {
    if (kind === "execute") {
      const result = await executeRemoteJob({ token, channel: "email", principal, eventId });
      const reply =
        result.kind === "refused"
          ? { status: result.reason === "expired" ? 410 : result.reason === "wrong_actor" ? 403 : 401, body: { ok: false, error: result.reason } }
          : result.kind === "conflict"
            ? { status: 409, body: { ok: false, error: "conflict" } }
            : result.kind === "failed"
              ? { status: 502, body: { ok: false, error: "execution_failed", status: result.job.status, jobId: result.job.id } }
              : { status: 200, body: { ok: true, status: result.job.status, jobId: result.job.id } };
      await recordApprovalChannelEvent({
        channel: "email",
        surface: "legacy_remote",
        remoteExecutionJobId: result.kind === "refused" || result.kind === "conflict" ? null : result.job.id,
        decision: "execute",
        outcome: result.kind,
        httpStatus: reply.status,
        method: "POST",
        path: new URL(req.url).pathname,
        headers: req.headers,
        body: text,
        responseStatus: reply.status,
        responseHeaders: { "content-type": "application/json" },
        responseBody: JSON.stringify(reply.body),
      });
      if (result.kind === "refused") return json({ ok: false, error: result.reason }, reply.status);
      if (result.kind === "conflict") return json({ ok: false, error: "conflict" }, 409);
      if (result.kind === "failed") {
        return json({ ok: false, error: "execution_failed", status: result.job.status, jobId: result.job.id }, 502);
      }
      return json({ ok: true, status: result.job.status, jobId: result.job.id });
    }

    const result = await decideApproval({
      token,
      channel: "email",
      decision: kind === "approve" ? "approved" : "rejected",
      principal,
      eventId,
    });
    const reply =
      result.kind === "refused"
        ? { status: result.reason === "expired" ? 410 : result.reason === "wrong_actor" ? 403 : 401, body: { ok: false, error: result.reason } }
        : result.kind === "conflict"
          ? { status: 409, body: { ok: false, error: "conflict" } }
          : { status: 200, body: { ok: true, status: result.request.status, requestId: result.request.id } };
    await recordApprovalChannelEvent({
      channel: "email",
      surface: "legacy_remote",
      approvalRequestId: result.kind === "refused" || result.kind === "conflict" ? null : result.request.id,
      decision: kind === "approve" ? "approved" : "rejected",
      outcome: result.kind,
      httpStatus: reply.status,
      method: "POST",
      path: new URL(req.url).pathname,
      headers: req.headers,
      body: text,
      responseStatus: reply.status,
      responseHeaders: { "content-type": "application/json" },
      responseBody: JSON.stringify(reply.body),
    });
    if (result.kind === "refused") return json({ ok: false, error: result.reason }, reply.status);
    if (result.kind === "conflict") return json({ ok: false, error: "conflict" }, 409);
    return json({ ok: true, status: result.request.status, requestId: result.request.id });
  } catch (error) {
    log.error("email_confirmation_failed", { error: error instanceof Error ? error.name : "Error" });
    return json({ ok: false, error: "internal error" }, 500);
  }
}
