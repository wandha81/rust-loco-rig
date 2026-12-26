/** Chat message/session/decision DTOs (moved from the lib/types hub in WP4 slice 4d). */

export interface ChatMessageDTO {
  id: number;
  role: "user" | "assistant";
  content: string;
  source: "user" | "model" | "local";
  sourceLabel: string;
  createdAt: string;
  /**
   * Record-specific actions resolved from live rows by the server for this reply. Keyed by the
   * exact marker token; absent for M1 messages and never accepted from the client.
   */
  verifiedActions?: Record<string, { href: string; label: string; hint: string }>;
  /**
   * An explicit harness decision verified from a live pending request for the owner-CEO. The
   * marker key is exact; the browser cannot supply this map or perform a decision from it alone.
   */
  verifiedDecisions?: Record<string, ChatVerifiedDecision>;
}

/** The minimal, non-sensitive projection a chat decision button may show. */
export interface ChatVerifiedDecision {
  requestId: string;
  decision: "approved" | "rejected";
  toolName: string;
  principalName: string;
  expiresAt: string | null;
}

/** Bounded pending-request context injected into the owner-CEO's prompt. */
export interface ChatDecisionContextDTO {
  canDecide: boolean;
  items: { requestId: string; toolName: string }[];
  csrfToken: string;
}

/**
 * One durable conversation. `sessionId` is the opaque key `chat_messages` uses; `messageCount` and
 * `lastActivityAt` are joined from the messages so the list never needs a second query.
 */
export interface ChatSessionDTO {
  sessionId: string;
  agentId: number;
  agentName: string;
  ownerId: number | null;
  title: string;
  /** "How this conversation should go" — empty when the CEO has not set one. */
  steer: string;
  archived: boolean;
  messageCount: number;
  /** ISO timestamp of the newest message, or null for a conversation with no messages yet. */
  lastActivityAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What the chat panel needs to render one conversation plus its switcher. */
export interface ChatSessionViewDTO {
  session: ChatSessionDTO | null;
  sessions: ChatSessionDTO[];
}

/** One open task fact for the staff-chat prompt (definition formerly in infrastructure/staff-post-read-model). */
export interface StaffChatTaskFact {
  title: string;
  status: string;
  points: number;
  projectCode: string;
  projectName: string;
  updatedAt: string;
}
