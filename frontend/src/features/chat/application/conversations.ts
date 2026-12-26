import type { ActionResult } from "@/shared/result";
import { isSessionKey, STALE_CONVERSATION_REFUSAL, type StaffChatPrincipal } from "../domain/session";

export { SESSION_KEY_RE as SESSION_KEY, STALE_CONVERSATION_REFUSAL } from "../domain/session";
export { isSessionKey };
export type { StaffChatPrincipal } from "../domain/session";

export interface SteerOutcome {
  ok: true;
  session: { steer: string };
}
export type SteerResult = SteerOutcome | { ok: false; error: string; field?: string };
export type NamedResult = { ok: true; session: { title: string } } | { ok: false; error: string };
export type ArchivedResult = { ok: true; session: { archived: boolean } } | { ok: false; error: string };

/**
 * Staff conversation persistence, injected by the server layer. Every operation is
 * scoped to the staff principal; another principal's conversation is reported with
 * the same stale refusal as a missing one.
 */
export interface ConversationPorts {
  setSteer(principal: StaffChatPrincipal, sessionId: string, steer: string): Promise<SteerResult>;
  rename(principal: StaffChatPrincipal, sessionId: string, title: string): Promise<NamedResult>;
  setArchived(principal: StaffChatPrincipal, sessionId: string, archived: boolean): Promise<ArchivedResult>;
}

/** "How this conversation should go". An empty string clears it, which applies to the next reply. */
export async function steerConversation(
  principal: StaffChatPrincipal,
  sessionId: string,
  steer: string,
  ports: ConversationPorts,
): Promise<ActionResult<{ steer: string }>> {
  if (!isSessionKey(sessionId)) return { ok: false, error: STALE_CONVERSATION_REFUSAL };
  const result = await ports.setSteer(principal, sessionId, steer);
  if (!result.ok) {
    return { ok: false, error: result.error, fields: result.field ? { [result.field]: result.error } : undefined };
  }
  return { ok: true, data: { steer: result.session.steer } };
}

/** Renames one conversation; the repository owns the trimming and the length rule. */
export async function renameConversation(
  principal: StaffChatPrincipal,
  sessionId: string,
  title: string,
  ports: ConversationPorts,
): Promise<ActionResult<{ title: string }>> {
  if (!isSessionKey(sessionId)) return { ok: false, error: STALE_CONVERSATION_REFUSAL };
  const result = await ports.rename(principal, sessionId, title);
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, data: { title: result.session.title } };
}

/** Archive (or restore) a conversation. Messages are never deleted by this path. */
export async function archiveConversation(
  principal: StaffChatPrincipal,
  sessionId: string,
  archived: boolean,
  ports: ConversationPorts,
): Promise<ActionResult<{ archived: boolean }>> {
  if (!isSessionKey(sessionId)) return { ok: false, error: STALE_CONVERSATION_REFUSAL };
  const result = await ports.setArchived(principal, sessionId, archived);
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, data: { archived: result.session.archived } };
}
