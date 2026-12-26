import { NextResponse } from "next/server";
import { getSession } from "@/features/identity";
import { listPendingHitlItems } from "@/features/approvals/infrastructure/pending";
import type { HitlFetchResult } from "@/features/approvals";
import { issueToolCsrfToken } from "@/platform/http/csrf";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("app.api.hitl.pending.route");
export const dynamic = "force-dynamic";

/**
 * The acting CEO's pending-decision feed.
 *
 * A real staff session is required; demo mode gets an empty queue because a governance
 * decision is refused there anyway. Each read mints a fresh CSRF token for the decision
 * POSTs (meetings and in-app tool approvals share the same signed token scheme). The feed
 * never decides anything on its own.
 */
export async function GET(): Promise<Response> {
  // Never redirect an API poll: demo mode and an expired session both get an empty queue.
  const session = await getSession().catch(() => null);
  if (!session) {
    const demo: HitlFetchResult = { ok: true, demo: true, csrfToken: "", items: [] };
    return NextResponse.json(demo);
  }

  try {
    const items = await listPendingHitlItems();
    const payload: HitlFetchResult = {
      ok: true,
      demo: false,
      csrfToken: issueToolCsrfToken(),
      items,
    };
    return NextResponse.json(payload, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    log.error("pending_hitl_queue_unavailable", { error: error });
    const payload: HitlFetchResult = { ok: false, error: "Pending decisions could not be loaded." };
    return NextResponse.json(payload, { status: 500 });
  }
}
