import "server-only";
import type { ActionResult } from "@/shared/result";

/** Bound at definition time. Neither the guard nor its principal comes from action arguments. */
export type Access<Principal> = () => Promise<ActionResult<Principal>>;

type SessionAccess<Session> = { mode: "session"; session: Session };
type DemoAccess = { mode: "demo" };
type StaffSession<Session> = SessionAccess<Session> & { actorId: number };
type StaffContext<Session> = StaffSession<Session> | (DemoAccess & { actorId: null });

/** The auth boundary owns session validation and whether demo mode is available. Never cache either. */
export function staffGuards<Session extends { agent: { id: number } }>(
  read: () => Promise<SessionAccess<Session> | DemoAccess>,
) {
  async function current(): Promise<StaffContext<Session>> {
    const access = await read();
    if (access.mode === "session") return { ...access, actorId: access.session.agent.id };
    if (access.mode === "demo") return { mode: "demo", actorId: null };
    throw new TypeError("Invalid staff access mode");
  }

  const staff: Access<StaffContext<Session>> = async () => ({ ok: true, data: await current() });

  function sessionOnly(refusal: string): Access<StaffSession<Session>> {
    return async () => {
      const access = await current();
      if (access.mode !== "session") return { ok: false, error: refusal };
      return { ok: true, data: access };
    };
  }

  return { staff, sessionOnly };
}

/**
 * Refuse demo mode before any parsing, for the writes whose inline guard refused it first.
 * The refusal is the caller's published message; the guard still runs on every call.
 */
export function demoRefusal<Principal extends { mode: string }>(
  access: Access<Principal>,
  refusal: string,
): Access<Principal> {
  return async () => {
    const result = await access();
    if (!result.ok) return result;
    if (result.data.mode === "demo") return { ok: false, error: refusal };
    return result;
  };
}
