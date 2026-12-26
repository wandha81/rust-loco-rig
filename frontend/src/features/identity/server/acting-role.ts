/**
 * Persisted operator view for the project board.
 *
 * The dashboard is operated in one of two fixed roles (see `project-policy.ts`).
 * The choice lives in a cookie so it survives reloads, and every server action reads
 * it again — the browser never decides what it is allowed to do.
 */
import { cookies } from "next/headers";
import {
  ACTING_ROLE_COOKIE,
  DEFAULT_ACTING_ROLE,
  isActingRole,
  type ActingRole,
} from "@/features/projects";

export async function getActingRole(): Promise<ActingRole> {
  const jar = await cookies();
  const value = jar.get(ACTING_ROLE_COOKIE)?.value;
  return isActingRole(value) ? value : DEFAULT_ACTING_ROLE;
}
