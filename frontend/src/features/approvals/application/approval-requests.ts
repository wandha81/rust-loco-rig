import type { ActionResult } from "@/shared/result";

export type ApprovalChannel = "telegram" | "discord" | "whatsapp" | "email";

export interface ApprovalRequestInput {
  action: string;
  description: string;
  payload: Record<string, unknown>;
  projectId?: number | null;
  channel: ApprovalChannel;
  channelRef: string;
}

export interface NoProject {
  projectId: number | null;
  actorId: number | null;
  actorName: string;
}

export interface CreatedApproval {
  id: number;
  expiresAt: string;
}

export interface ApprovalSubmissionDeps {
  /** The cookie-held acting role and its bot; never the request body. */
  acting(): Promise<{ role: string; bot: { id: number; name: string } | null }>;
  /** Null when no valid APPROVAL_TOKEN_SECRET is configured. */
  create(input: ApprovalRequestInput & NoProject): Promise<CreatedApproval | null>;
}

export const APPROVAL_ROLE_REFUSAL = "Only CTO or IT Management can create approval requests.";
export const APPROVAL_TOKEN_REFUSAL = "Approval requests are unavailable until a valid APPROVAL_TOKEN_SECRET is configured.";
const APPROVER_ROLES: readonly string[] = ["cto", "manager"];

/**
 * Creates one remote approval request. The acting role decides eligibility, the acting bot is
 * snapped as the actor, and only the id and the fixed 24-hour expiry cross the boundary — the
 * signed bearer and the provider reference never do.
 */
export async function submitApprovalRequest(
  input: ApprovalRequestInput,
  deps: ApprovalSubmissionDeps,
): Promise<ActionResult<CreatedApproval>> {
  const acting = await deps.acting();
  if (!APPROVER_ROLES.includes(acting.role)) return { ok: false, error: APPROVAL_ROLE_REFUSAL };

  const created = await deps.create({
    action: input.action,
    description: input.description,
    payload: input.payload,
    projectId: input.projectId ?? null,
    actorId: acting.bot?.id ?? null,
    actorName: acting.bot?.name ?? "",
    channel: input.channel,
    channelRef: input.channelRef,
  });
  if (!created) return { ok: false, error: APPROVAL_TOKEN_REFUSAL };
  return { ok: true, data: { id: created.id, expiresAt: created.expiresAt } };
}
