import type { ActionResult } from "@/shared/result";

export interface PendingQuery {
  projectId: number | null;
  actorId: number | null;
}

export interface PendingApproval {
  id: number;
  action: string;
  description: string;
  status: string;
  channel: string;
  expiresAt: string;
}

export interface PendingApprovalDeps {
  /**
   * Pending, unexpired rows. The helper filters on `!== undefined`, so the nulls this port
   * receives are real filters, not "any": an absent scope narrows to unattributed rows.
   */
  list(query: PendingQuery): Promise<PendingApproval[]>;
}

/** Lists pending requests, projecting only the six fields the inbox shows. */
export async function listPendingApprovals(
  query: PendingQuery,
  deps: PendingApprovalDeps,
): Promise<ActionResult<{ requests: PendingApproval[] }>> {
  const rows = await deps.list(query);
  return {
    ok: true,
    data: {
      requests: rows.map(({ id, action, description, status, channel, expiresAt }) => ({
        id,
        action,
        description,
        status,
        channel,
        expiresAt,
      })),
    },
  };
}
