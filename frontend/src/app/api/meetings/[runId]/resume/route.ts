import { NextResponse } from "next/server";
import { getSession } from "@/features/identity";
import { parseMeetingResumePayload } from "@/features/meetings/domain/meeting";
import { getMeetingRunByRunId, queueMeetingResume } from "@/features/meetings/infrastructure/runtime-store";
import { issueToolCsrfToken, verifyToolCsrfToken } from "@/platform/http/csrf";
import { readBoundedRequestText, RequestBodyTooLarge } from "@/platform/http/request-body";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 4 * 1024;
const RUN_ID_RE = /^[0-9a-f-]{36}$/i;

/**
 * The HITL decision endpoint for a supervisor-driven meeting run.
 *
 * GET reads the pending draft for the signed-in staff operator. POST records a decision and
 * hands the run back to the durable worker; it never runs the graph in the request. Demo mode
 * is refused: a meeting decision is a governance action, not a harmless edit.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ runId: string }> },
): Promise<Response> {
  const session = await getSession().catch(() => null);
  if (!session) return NextResponse.json({ ok: false, error: "Sign in to view this meeting." }, { status: 401 });

  const { runId } = await context.params;
  if (!RUN_ID_RE.test(runId)) return NextResponse.json({ ok: false, error: "That meeting run was not found." }, { status: 404 });
  const run = await getMeetingRunByRunId(runId);
  if (!run) return NextResponse.json({ ok: false, error: "That meeting run was not found." }, { status: 404 });

  return NextResponse.json({
    ok: true,
    // Minted per read, like the email review route: the client posts it back with the decision.
    csrfToken: issueToolCsrfToken(),
    run: {
      runId: run.runId,
      status: run.status,
      callerName: run.callerName,
      kind: run.kind,
      place: run.place,
      agenda: run.agenda,
      participantIds: run.participantIds,
      draftTranscript: run.draftTranscript,
      subjects: run.subjects,
      expiresAt: run.expiresAt,
      stopReason: run.stopReason,
    },
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ runId: string }> },
): Promise<Response> {
  const session = await getSession().catch(() => null);
  if (!session) return NextResponse.json({ ok: false, error: "Sign in to decide this meeting." }, { status: 401 });

  const { runId } = await context.params;
  if (!RUN_ID_RE.test(runId)) return NextResponse.json({ ok: false, error: "That meeting run was not found." }, { status: 404 });

  let text: string;
  try {
    text = await readBoundedRequestText(request, MAX_BODY_BYTES);
  } catch (error) {
    if (error instanceof RequestBodyTooLarge) return NextResponse.json({ ok: false, error: "That request is too large." }, { status: 413 });
    return NextResponse.json({ ok: false, error: "That request body is not readable." }, { status: 400 });
  }
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = text ? JSON.parse(text) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "That request body is not valid JSON." }, { status: 400 });
  }

  const csrf = request.headers.get("x-csrf-token") ?? body.csrf_token;
  if (!verifyToolCsrfToken(csrf)) {
    return NextResponse.json({ ok: false, error: "This form has expired. Reload the meeting and try again." }, { status: 403 });
  }

  const resume = parseMeetingResumePayload(body);
  if (!resume) return NextResponse.json({ ok: false, error: "Choose approve, a deeper dive or stop." }, { status: 400 });

  const queued = await queueMeetingResume(runId, resume);
  if (!queued.ok) {
    const status = queued.code === "not_found" ? 404 : queued.code === "expired" ? 410 : 409;
    const error = queued.code === "not_found"
      ? "That meeting run was not found."
      : queued.code === "expired"
        ? "The confirmation window for this meeting has expired."
        : "This meeting is no longer waiting for a decision.";
    return NextResponse.json({ ok: false, error }, { status });
  }
  return NextResponse.json({ ok: true, status: "queued", runId });
}
