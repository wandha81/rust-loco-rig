import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { assistantSettings } from "@/platform/db/schema/index";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import { getKeySlots, normalizeUserAgent } from "@/platform/ai/request-shaping";
import type { RequestOptionsDTO } from "../domain/defaults";
import { REQUEST_OPTIONS_KEY } from "@/features/agents";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.agents.infrastructure.request-options");
export async function getRequestOptions(): Promise<RequestOptionsDTO> {
  await ensureSeed();
  let defaultUserAgent = "";
  try {
    const [row] = await db
      .select({ value: assistantSettings.value })
      .from(assistantSettings)
      .where(eq(assistantSettings.key, REQUEST_OPTIONS_KEY))
      .limit(1);
    if (row?.value) {
      const parsed = JSON.parse(row.value) as { defaultUserAgent?: unknown };
      defaultUserAgent = normalizeUserAgent(parsed.defaultUserAgent);
    }
  } catch (err) {
    log.error("request_options_could_not_be_parsed", { error: err });
  }
  return { keySlots: getKeySlots(), defaultUserAgent };
}
