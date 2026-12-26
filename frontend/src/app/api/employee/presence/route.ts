import { NextResponse } from "next/server";
import { getEmployeeSession } from "@/features/employee";
import { isEmployeeViewEnabled } from "@/features/employee";
import { parsePresenceSample } from "@/features/workspace";
import { clearPresence, getActivePresences, upsertPresence } from "@/features/workspace/infrastructure/presence";
import { readBoundedRequestText, RequestBodyTooLarge } from "@/platform/http/request-body";
import { takeRateLimitSlot } from "@/features/identity";

export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 2_048;

// Heartbeats run every ~800 ms; allow generous headroom but refuse floods.
// N3.2: the window is durable (SQLite bucket), so it survives restarts and is shared by processes.
async function allow(accountId: number): Promise<boolean> {
  const { allowed } = await takeRateLimitSlot({
    scope: "employee-presence",
    identity: String(accountId),
    limit: 120,
    windowMs: 60_000,
  });
  return allowed;
}

const disabled = () => NextResponse.json({ error: "Not found." }, { status: 404 });
const unauthenticated = () => NextResponse.json({ error: "Sign in to the employee view." }, { status: 401 });

/** Co-workers on the floor right now (the caller's own presence is excluded). */
export async function GET() {
  if (!isEmployeeViewEnabled()) return disabled();
  const session = await getEmployeeSession();
  if (!session) return unauthenticated();
  const presences = await getActivePresences({ excludeAccountId: session.accountId });
  return NextResponse.json({ presences });
}

/** Heartbeat: publish (or move) this employee's avatar and accompanying bot. */
export async function POST(req: Request) {
  if (!isEmployeeViewEnabled()) return disabled();
  const session = await getEmployeeSession();
  if (!session) return unauthenticated();
  if (!(await allow(session.accountId))) return NextResponse.json({ error: "Slow down." }, { status: 429 });
  let body: unknown;
  try {
    // Streamed and bounded: chunked bodies are capped as well as declared sizes.
    body = JSON.parse(await readBoundedRequestText(req, MAX_BODY_BYTES));
  } catch (error) {
    if (error instanceof RequestBodyTooLarge) {
      return NextResponse.json({ error: "Body too large." }, { status: 413 });
    }
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const sample = parsePresenceSample(body);
  if (!sample) return NextResponse.json({ error: "Invalid presence sample." }, { status: 400 });
  await upsertPresence(session.accountId, sample);
  return NextResponse.json({ ok: true });
}

/** Best-effort leave notification; stale rows expire on their own after the TTL regardless. */
export async function DELETE() {
  if (!isEmployeeViewEnabled()) return disabled();
  const session = await getEmployeeSession();
  if (!session) return unauthenticated();
  await clearPresence(session.accountId);
  return NextResponse.json({ ok: true });
}
