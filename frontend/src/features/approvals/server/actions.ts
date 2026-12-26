"use server";

import { z } from "zod";
import { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/shared/result";
import type { ApprovalRequestInput, CreatedApproval } from "../application/approval-requests";
import { submitApprovalRequest } from "../application/approval-requests";
import type { PendingApproval, PendingQuery } from "../application/pending-approvals";
import { listPendingApprovals } from "../application/pending-approvals";
import { approvalDeps } from "./deps";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.approvals.server.actions");
// The published surface never narrowed these inputs, so the pipeline passes them through
// untouched rather than introducing a stricter contract mid-move.
const requestInput = z.transform((raw: ApprovalRequestInput) => raw);
const pendingInput = z.transform(
  (raw: { projectId?: number | null; actorId?: number | null } | undefined): PendingQuery => ({
    projectId: raw?.projectId ?? null,
    actorId: raw?.actorId ?? null,
  }),
);

const submit = defineAction({
  access: staffAccess,
  input: requestInput,
  invalid: "The approval request could not be created. Please try again.",
  run: (input: ApprovalRequestInput) => submitApprovalRequest(input, approvalDeps),
  revalidate: [["/dashboard"], ["/audit"]],
  unexpected(error) {
    log.error("createapprovalrequest_failed", { error: error });
    return { ok: false, error: "The approval request could not be created. Please try again." };
  },
});

const list = defineAction({
  access: staffAccess,
  input: pendingInput,
  invalid: "The approval requests could not be loaded. Please try again.",
  run: (query: PendingQuery) => listPendingApprovals(query, approvalDeps),
  unexpected(error) {
    log.error("getpendingapprovals_failed", { error: error });
    return { ok: false, error: "The approval requests could not be loaded. Please try again." };
  },
});

/**
 * Create a remote approval request. Its signed bearer remains server-side and is never included
 * in the client response. Tokens are single-use and expire after the fixed 24-hour policy window.
 */
export async function createApprovalRequest(input: ApprovalRequestInput): Promise<ActionResult<CreatedApproval>> {
  return submit(input);
}

/**
 * List pending (non-expired) approval requests, optionally scoped to a project or actor.
 * Used by the UI to show what awaits remote action.
 */
export async function getPendingApprovals(input?: {
  projectId?: number | null;
  actorId?: number | null;
}): Promise<ActionResult<{ requests: PendingApproval[] }>> {
  return list(input);
}
