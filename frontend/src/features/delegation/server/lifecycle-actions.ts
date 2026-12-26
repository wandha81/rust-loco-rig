"use server";

import { z } from "zod";
import { staffAccess } from "@/features/identity";
import { getProjectDelegation } from "../infrastructure/delegation-read-model";
import { defineAction } from "@/platform/actions/define-action";
import { decideProjectDelegationLifecycleGate, startProjectDelegationLifecycle } from "../infrastructure/lifecycle-runner";
import { logDelegationError } from "../infrastructure/operational-log";
import type { DelegationPhase } from "../domain/lifecycle";
import type { LifecycleGateDecision } from "../domain/lifecycle";

const startInput = z.object({ runId: z.string().regex(/^[A-Za-z0-9._:-]{1,120}$/) }).strict();
const decisionInput = z.object({
  runId: z.string().regex(/^[A-Za-z0-9._:-]{1,120}$/),
  phase: z.enum(["PH01", "PH02", "PH03", "PH04", "PH05", "PH06", "PH07", "PH08"]),
  gateVersion: z.number().int().positive(),
  decision: z.enum(["APPROVE", "REVISE", "HOLD", "REJECT", "CANCEL"]),
  note: z.string().trim().max(500).optional(),
  review: z.object({
    acknowledgedCriteria: z.array(z.string().max(240)).max(8),
    evidenceReferences: z.array(z.string().max(240)).max(12),
  }).strict().optional(),
}).strict();

const start = defineAction({
  access: staffAccess,
  input: startInput,
  invalid: "Unknown delegation run.",
  authorize: (_input, principal) => principal.mode === "session" ? undefined : { ok: false, error: "Lifecycle gates require a real staff session." },
  async run(input) {
    const result = await startProjectDelegationLifecycle(input.runId);
    if (!result.ok) return result;
    const run = await getProjectDelegation(input.runId);
    return run ? { ok: true as const, data: run } : { ok: false as const, error: "The delegation run could not be reloaded." };
  },
  revalidate: (run) => [["/delegations"], ["/project/" + run.projectId]],
  unexpected(error) {
    logDelegationError("start project lifecycle failed", error);
    return { ok: false, error: "The lifecycle gate could not be started." };
  },
});

const decide = defineAction({
  access: staffAccess,
  input: decisionInput,
  invalid: "Review the current lifecycle gate and choose a valid decision.",
  authorize: (_input, principal) => principal.mode === "session" ? undefined : { ok: false, error: "Lifecycle gates require a real staff session." },
  async run(input, principal) {
    const actorId = principal.mode === "session" ? principal.actorId : 0;
    const outcome = await decideProjectDelegationLifecycleGate({
      ...input,
      phase: input.phase as DelegationPhase,
      decision: input.decision as LifecycleGateDecision,
      actorId,
    });
    if (!outcome.ok) return outcome;
    const run = await getProjectDelegation(input.runId);
    return run ? { ok: true as const, data: run } : { ok: false as const, error: "The delegation run could not be reloaded." };
  },
  revalidate: (run) => [["/delegations"], ["/project/" + run.projectId]],
  unexpected(error) {
    logDelegationError("decide project lifecycle gate failed", error);
    return { ok: false, error: "The lifecycle decision could not be recorded." };
  },
});

export async function startProjectLifecycleGates(input: { runId: string }) { return start(input); }
export async function decideProjectLifecycleGate(input: {
  runId: string; phase: DelegationPhase; gateVersion: number; decision: LifecycleGateDecision; note?: string;
  review?: { acknowledgedCriteria: string[]; evidenceReferences: string[] };
}) { return decide(input); }
