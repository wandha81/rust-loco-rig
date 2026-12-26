import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { otelIngestToken } from "@/platform/config/observability";
import { persistOtlpBatch } from "@/features/telemetry/infrastructure/span-store";
import { readBoundedRequestText, RequestBodyTooLarge } from "@/platform/http/request-body";

/**
 * D5 OTLP/HTTP JSON ingest (ADR-0030 §3.5, adapted fail-closed).
 *
 * This route is self-authenticating (see `src/proxy.ts`): it does NOT accept staff
 * cookies as its credential. The only accepted credential is `Bearer OTEL_INGEST_TOKEN`
 * (>= 32 chars, timing-safe compared). Unset/short token => 503 disabled; wrong token
 * => 401. In-process spans never use this route (the exporter writes directly).
 */
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1_000_000;

function bearerMatches(header: string | null, expected: string): boolean {
  if (!header || !header.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice("Bearer ".length).trim());
  const wanted = Buffer.from(expected);
  if (given.length !== wanted.length) return false;
  return timingSafeEqual(given, wanted);
}

export async function POST(request: Request): Promise<Response> {
  const token = otelIngestToken();
  if (!token) {
    return NextResponse.json({ error: "OTLP ingest is disabled (OTEL_INGEST_TOKEN unset or too short)." }, { status: 503 });
  }
  if (!bearerMatches(request.headers.get("authorization"), token)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    return NextResponse.json({ error: "OTLP/JSON requires application/json (protobuf is not accepted)." }, { status: 415 });
  }
  let text: string;
  try {
    text = await readBoundedRequestText(request, MAX_BODY_BYTES);
  } catch (error) {
    if (error instanceof RequestBodyTooLarge) {
      return NextResponse.json({ error: "OTLP batch too large." }, { status: 413 });
    }
    return NextResponse.json({ error: "Unreadable body." }, { status: 400 });
  }
  let body: unknown;
  try {
    body = JSON.parse(text) as unknown;
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || !Array.isArray((body as Record<string, unknown>).resourceSpans)) {
    return NextResponse.json({ error: "Expected an OTLP JSON traces body (resourceSpans[])." }, { status: 400 });
  }
  const result = await persistOtlpBatch(body);
  return NextResponse.json({
    partialSuccess: {
      rejectedSpans: String(result.rejected),
      ...(result.rejected > 0 ? { errorMessage: "Some spans were rejected (malformed or over batch/stream bounds); accepted spans were persisted." } : {}),
    },
  }, { status: 200 });
}
