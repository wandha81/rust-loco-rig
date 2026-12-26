import "server-only";
import { cookies } from "next/headers";
import {db} from "@/platform/db/client";
import { assistantSettings } from "@/platform/db/schema/index";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import type { StaffingPolicyRepository, ViewPreference } from "../application/preferences";
import { ACTING_ROLE_COOKIE, type ActingRole } from "../domain/project-policy";
import { envIsLiteral } from "@/platform/config/env";

const ONE_YEAR = 60 * 60 * 24 * 365;

/** Only callable from a server action or route handler. */
async function saveActingRole(role: ActingRole): Promise<void> {
  const jar = await cookies();
  jar.set(ACTING_ROLE_COOKIE, role, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: ONE_YEAR,
    secure: envIsLiteral("NODE_ENV", "production"),
  });
}

export const boardView: ViewPreference = { saveView: saveActingRole };

export const staffingPolicyRepository: StaffingPolicyRepository = {
  prepare: ensureSeed,
  async savePolicy(value) {
    await db.insert(assistantSettings).values({ key: "project_policy", value, updatedAt: new Date() })
      .onConflictDoUpdate({ target: assistantSettings.key, set: { value, updatedAt: new Date() } });
  },
};
