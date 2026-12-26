import "server-only";
import { eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import { agents } from "@/platform/db/schema/index";

/** Resolve the optional actor label used by best-effort media call telemetry. */
export async function findMediaAuditActorName(actorId: number): Promise<string | undefined> {
  const [agent] = await db
    .select({ name: agents.name })
    .from(agents)
    .where(eq(agents.id, actorId))
    .limit(1);
  return agent?.name;
}
