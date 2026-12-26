import { isSessionKey, type StaffChatPrincipal } from "../domain/session";

/** The session facts a chat turn needs before any model or tool work begins. */
export interface ChatTurnSession {
  sessionId: string;
  agentId: number;
  ownerId: number | null;
  title: string;
  steer: string;
  archived: boolean;
}

/** Session registration for one staff turn, injected by the server layer. */
export interface ChatTurnSessionPort {
  ensure(
    principal: StaffChatPrincipal,
    input: { sessionId: string; agentId: number; firstMessage?: string },
  ): Promise<ChatTurnSession | null>;
}

export interface ChatTurnPorts {
  sessions: ChatTurnSessionPort;
}

export type BeginChatTurnResult =
  | { ok: true; session: ChatTurnSession }
  | { ok: false; status: 404 | 409; error: string; archived?: true };

/**
 * Begins one staff chat turn: validates the conversation key, registers or loads
 * the principal-scoped session, and refuses archived conversations. A session
 * belonging to another staff owner, another bot, or an employee account is
 * indistinguishable from a missing one (404) — it is never adopted into the turn.
 * Title derivation from the first message happens inside the session port.
 */
export async function beginStaffChatTurn(
  input: {
    principal: StaffChatPrincipal;
    sessionId: string;
    agentId: number;
    message: string;
  },
  ports: ChatTurnPorts,
): Promise<BeginChatTurnResult> {
  if (!isSessionKey(input.sessionId) || !Number.isInteger(input.agentId)) {
    return { ok: false, status: 404, error: "That conversation does not exist." };
  }
  const session = await ports.sessions.ensure(input.principal, {
    sessionId: input.sessionId,
    agentId: input.agentId,
    firstMessage: input.message,
  });
  if (!session) {
    return { ok: false, status: 404, error: "That conversation does not exist." };
  }
  if (session.archived) {
    return {
      ok: false,
      status: 409,
      error: "This conversation is archived. Restore it to keep talking.",
      archived: true,
    };
  }
  return { ok: true, session };
}
