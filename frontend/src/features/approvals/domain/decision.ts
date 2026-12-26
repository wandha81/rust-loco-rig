export type ApprovalDecision = "approved" | "rejected";
export type ApprovalChannel = "telegram" | "discord" | "whatsapp" | "email";

export type ApprovalPrincipal =
  | { kind: "provider"; actorRef: string }
  | { kind: "session"; actorId: number; actorName: string };

/** Pure state-machine outcomes; infrastructure attaches the persisted request DTO. */
export type ApprovalDecisionOutcome =
  | { kind: "applied" }
  | { kind: "duplicate" }
  | { kind: "conflict" }
  | { kind: "refused"; reason: "disabled" | "invalid" | "wrong_channel" | "wrong_actor" | "expired" | "malformed" };

export interface ApprovalDecisionInput {
  reference?: string | null;
  token?: string | null;
  channel: ApprovalChannel;
  decision: ApprovalDecision;
  principal: ApprovalPrincipal;
  /** Provider event id, or a stable hash of the browser CSRF challenge. */
  eventId: string;
}
