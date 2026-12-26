"use server";

import { z } from "zod";
import { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/shared/result";
import type { ProjectDelegationDTO } from "../infrastructure/delegation-read-model";
import {
  UNKNOWN_RUN_REFUSAL,
  decideDelegation,
  runDelegation,
  type DelegationDecisionInput,
  type DelegationInput,
} from "../application/delegation";
import { delegationDeps, projectDelegationEnabled } from "./deps";
import { logDelegationError } from "../infrastructure/operational-log";

// The published surfaces never narrowed these inputs; the use cases own the rules.
const runInput = z.transform((raw: DelegationInput) => raw);
const decisionInput = z.transform((raw: DelegationDecisionInput) => raw);

const runAction = defineAction({
  access: staffAccess,
  input: runInput,
  invalid: UNKNOWN_RUN_REFUSAL,
  run: (input: DelegationInput, access: { mode: string }) =>
    runDelegation<ProjectDelegationDTO>(input, access.mode === "session", projectDelegationEnabled(), delegationDeps),
  unexpected(error) {
    logDelegationError("runProjectDelegation failed", error);
    return { ok: false, error: "The delegation run could not be started. Please try again." };
  },
});

const decideAction = defineAction({
  access: staffAccess,
  input: decisionInput,
  invalid: "Choose approve or reject.",
  run: (input: DelegationDecisionInput, access: { mode: string }) =>
    decideDelegation<ProjectDelegationDTO>(input, access.mode === "session", projectDelegationEnabled(), delegationDeps),
  unexpected(error) {
    logDelegationError("decideProjectDelegation failed", error);
    return { ok: false, error: "The delegation decision could not be recorded. Please try again." };
  },
});

/**
 * Start (or continue) a queued durable project-delegation run from the project page's
 * Play/Continue button. Same guards as the approval decision: a real staff session, and the
 * delegation flag on.
 */
export async function runProjectDelegation(input: { runId: string }): Promise<ActionResult<ProjectDelegationDTO>> {
  return runAction(input);
}

/**
 * Human approval for a durable project-delegation run: records the decision through the
 * existing interrupt and refuses demo mode or a non-session principal.
 */
export async function decideProjectDelegation(input: {
  runId: string;
  decision: "approved" | "rejected";
  note?: string;
}): Promise<ActionResult<ProjectDelegationDTO>> {
  return decideAction(input);
}
