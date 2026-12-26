import "server-only";

import { resolveCeo } from "@/platform/auth/ceo";
import type { StaffAccess } from "@/features/identity";
import { issueToolCsrfToken } from "@/platform/http/csrf";
import { toolHarnessFlags } from "../domain/loop-contract";
import { resolveConfiguredToolApprover } from "@/features/tooling";
import { toolApproverEmails } from "@/features/approvals";
import { pendingChatDecisions } from "../infrastructure/chat-decisions";
import type { ChatDecisionContextDTO } from "../domain/chat-dto";
import { envSnapshot } from "@/platform/config/env";

const EMPTY: ChatDecisionContextDTO = { canDecide: false, items: [], csrfToken: "" };

/**
 * The only source of chat decision authority. Reuses the harness's live owner-operator check and
 * the same CSRF token as the review page; demo mode and a bot that is not the owner-CEO get none.
 */
export async function chatDecisionContext({
  access,
  agents,
  ownerId,
  agentId,
  sessionOwnerId,
}: {
  access: StaffAccess;
  agents: readonly { id: number; rank: string; isOwner: boolean; isRetired?: boolean }[];
  ownerId: number | null;
  agentId: number;
  sessionOwnerId: number | null | undefined;
}): Promise<ChatDecisionContextDTO> {
  if (access.mode !== "session") return EMPTY;
  const ceo = resolveCeo(agents);
  const approver = await resolveConfiguredToolApprover().catch(() => null);
  const flags = toolHarnessFlags(process.env);
  const canDecide =
    !!ceo &&
    ceo.id === ownerId &&
    sessionOwnerId === ownerId &&
    !!approver &&
    approver.id === access.session.agent.id &&
    approver.id === ceo.id &&
    flags.harness &&
    toolApproverEmails(envSnapshot()).length > 0;
  if (!canDecide) return EMPTY;

  const rows = await pendingChatDecisions(agentId, true).catch(() => []);
  return {
    canDecide: true,
    items: rows.map((row) => ({ requestId: row.requestId, toolName: row.toolName })),
    csrfToken: issueToolCsrfToken(),
  };
}
