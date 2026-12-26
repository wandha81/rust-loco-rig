import { NextResponse } from "next/server";
import { z } from "zod";
import { staffApiAccess } from "@/app/api/helpers/staff-access";
import { isDeepAgentCoreEnabled } from "@/features/delegation/infrastructure/deepagent/graph";
import { processContinuationById } from "@/features/delegation/infrastructure/deepagent/continuations";
import { readBoundedRequestText, RequestBodyTooLarge } from "@/platform/http/request-body";

const ContinueBodySchema = z.object({
  continuationId: z.string().min(1).max(128),
});

export async function POST(req: Request) {
  if (!isDeepAgentCoreEnabled()) {
    return NextResponse.json({ error: "deepagent_core_disabled" }, { status: 404 });
  }

  const gate = await staffApiAccess();
  if (!gate.ok) return gate.response;
  const access = gate.access;

  let body: unknown;
  try {
    body = JSON.parse(await readBoundedRequestText(req, 16_384));
  } catch (error) {
    if (error instanceof RequestBodyTooLarge) {
      return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
    }
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = ContinueBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }

  const principalId = access.mode === "session" ? String(access.session.agent.id) : "disabled";
  const result = await processContinuationById(
    parsed.data.continuationId,
    `http-${principalId}`,
    principalId,
  );

  if (!result.ok && result.status === "rejected") {
    return NextResponse.json(result, { status: 403 });
  }

  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
