/**
 * CR-graph stage actors (extracted from `controller.ts`): server-verified
 * human session actors and the autonomous-authority refusal gate.
 */
import "server-only";
import { and, eq } from "drizzle-orm";
import { authUsers } from "@/platform/db/schema/index";
import { emitCrGraphAuditEvent } from "./audit";
import { crRefusal, hasControlChars, isForbiddenCrAction, type CrForbiddenAction, type CrResult, type CrStage } from "./contracts";
import { crDogfoodEnabled } from "./flags";

export interface HumanSessionActor {
  actorKind: "human";
  authMode: "session";
  userId: number;
  username: string;
}

export type AnyCallerActor =
  | HumanSessionActor
  | { actorKind: "child_agent" | "system" | "human"; authMode?: string; userId?: number; username?: string };

export async function verifyHumanSessionActor(actor: AnyCallerActor | undefined, crKey: string, action: string): Promise<CrResult<HumanSessionActor>> {
  if (
    !actor
    || actor.actorKind !== "human"
    || actor.authMode !== "session"
    || typeof actor.userId !== "number"
    || !Number.isSafeInteger(actor.userId)
    || actor.userId <= 0
    || typeof actor.username !== "string"
    || actor.username.trim().length === 0
  ) {
    emitCrGraphAuditEvent("sdlc.cr_graph.authority_refused", { crKey, action, reason: "non_human_or_non_session" });
    return crRefusal("authority_refused");
  }

  const { db } = await import("@/platform/db/client");
  const [user] = await db
    .select({ id: authUsers.id, username: authUsers.username })
    .from(authUsers)
    .where(eq(authUsers.id, actor.userId))
    .limit(1);

  if (!user || user.username !== actor.username) {
    emitCrGraphAuditEvent("sdlc.cr_graph.authority_refused", { crKey, action, reason: "unknown_staff_user" });
    return crRefusal("authority_refused");
  }

  return {
    ok: true,
    value: { actorKind: "human", authMode: "session", userId: user.id, username: user.username },
  };
}

export function validBoundedText(value: unknown, maxLen: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLen && !hasControlChars(value);
}

/**
 * Explicit T-8 refusal entrypoint for all 11 forbidden autonomous actions.
 * Always fails closed, emits `sdlc.cr_graph.authority_refused`, and never writes state.
 */

export function refuseAutonomousCrAction(input: {
  action: CrForbiddenAction | string;
  crKey?: string;
  stage?: CrStage;
}): CrResult<never> {
  if (!crDogfoodEnabled()) return crRefusal("disabled");
  if (!isForbiddenCrAction(input.action)) return crRefusal("validation");
  const code = input.action === "execute_implementation_code" ? "p2_execution_blocked" : "authority_refused";
  emitCrGraphAuditEvent("sdlc.cr_graph.authority_refused", {
    crKey: input.crKey ?? null,
    stage: input.stage ?? null,
    action: input.action,
    code,
  });
  return crRefusal(code);
}
