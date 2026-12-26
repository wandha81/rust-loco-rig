import "server-only";
import { inboxRepository } from "../infrastructure/inbox";

/** The single binding for the inbox use cases. */
export const inboxDeps = {
  saveAgent: inboxRepository.saveAgent,
  selectedBot: inboxRepository.selectedBot,
  unreadIds: inboxRepository.unreadIds,
  markRead: inboxRepository.markRead,
  markReadBatch: inboxRepository.markReadBatch,
  dismiss: inboxRepository.dismiss,
};
