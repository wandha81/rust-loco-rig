import "server-only";
import { getOwnerId } from "@/features/agents";
import { chatFeedbackRepository } from "../infrastructure/chat-feedback";
import { chatToolGateRepository } from "../infrastructure/chat-tool-gates";
import { conversationRepository } from "../infrastructure/conversations";
import type { StaffChatPrincipal } from "../domain/session";

/**
 * The staff principal for conversation operations: the owner-CEO bot id, or null
 * in the deliberate demo/null-owner case. Resolved fresh on every call so a
 * workspace without an owner bot scopes to null-owner rows only.
 */
export async function staffChatPrincipal(agentId?: number): Promise<StaffChatPrincipal> {
  const ownerId = await getOwnerId();
  return agentId === undefined ? { ownerId } : { ownerId, agentId };
}

export const conversationDeps = {
  setSteer: conversationRepository.setSteer,
  rename: conversationRepository.rename,
  setArchived: conversationRepository.setArchived,
};

export const chatToolGateDeps = {
  ownerCeoExists: chatToolGateRepository.ownerCeoExists,
  validate: chatToolGateRepository.validate,
  save: chatToolGateRepository.save,
  current: chatToolGateRepository.current,
};

export const chatFeedbackDeps = {
  operator: chatFeedbackRepository.operator,
  operatorError: chatFeedbackRepository.operatorError,
  archive: chatFeedbackRepository.archive,
};
