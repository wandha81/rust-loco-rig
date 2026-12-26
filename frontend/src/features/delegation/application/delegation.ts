import type { ActionResult } from "@/shared/result";

/**
 * The durable project-delegation writes. The run itself is created and executed by the worker;
 * these use cases only start/continue a queued run and record the human decision, so the guard
 * order (session, flag, input, claim) and every published message live here.
 */

/** The part of a delegation run these use cases read; the full DTO satisfies it structurally. */
export interface DelegationRun {
  runId: string;
  projectId: number;
  status: string;
  errorDetail: string | null;
}

/** What the pipeline reports about one targeted claim. */
export interface DelegationClaim {
  claimed: boolean;
  completed: boolean;
  code?: string;
}

export interface DelegationInput {
  runId: string;
}

export interface DelegationDecisionInput {
  runId: string;
  decision: "approved" | "rejected";
  note?: string;
}

export interface DelegationPorts<R extends DelegationRun> {
  /** One targeted claim plus the existing pipeline, under the staff-console worker label. */
  process(runId: string, workerId: string): Promise<DelegationClaim>;
  load(runId: string): Promise<R | null>;
  resume(input: DelegationDecisionInput): Promise<{ ok: true; run: R } | { ok: false; error: string }>;
  /** Invalidation is a step in the sequence: the console tags fire before the run is reloaded. */
  revalidate(path: string): void;
}

export const PROJECT_DELEGATION_DISABLED =
  "Project delegation is disabled. Set SDLC_PROJECT_DELEGATION_ENABLED=true to enable it.";
export const RUN_SESSION_REFUSAL = "Running project delegation requires a real staff session.";
export const DECIDE_SESSION_REFUSAL = "Project delegation decisions require a real staff session.";
export const UNKNOWN_RUN_REFUSAL = "Unknown delegation run.";
export const DECISION_REFUSAL = "Choose approve or reject.";
export const RELOAD_REFUSAL = "The delegation run could not be reloaded.";
export const CLAIM_UNKNOWN_REFUSAL = "The delegation run could not be started.";

/** One message per pipeline claim refusal; the pipeline's own codes are the keys. */
export const CLAIM_REFUSALS: Readonly<Record<string, string>> = {
  disabled: PROJECT_DELEGATION_DISABLED,
  missing: "That delegation run no longer exists.",
  busy: "That delegation run is already being processed.",
  awaiting_approval: "That delegation is waiting for an approval decision on the kickoff document.",
  approved: "That delegation is already approved.",
  rejected: "That delegation was rejected.",
  failed: "That delegation has failed and can no longer run.",
  expired: "That delegation has expired.",
};

/**
 * Start (or continue) a queued run from the project page's Play/Continue button. A real staff
 * session and the delegation flag are checked before the input; the console tags are invalidated
 * before any claim refusal is reported, exactly as the project page has always seen it.
 */
export async function runDelegation<R extends DelegationRun>(
  input: DelegationInput,
  staffSession: boolean,
  enabled: boolean,
  ports: DelegationPorts<R>,
): Promise<ActionResult<R>> {
  if (!staffSession) return { ok: false, error: RUN_SESSION_REFUSAL };
  if (!enabled) return { ok: false, error: PROJECT_DELEGATION_DISABLED };
  if (typeof input?.runId !== "string" || !input.runId) return { ok: false, error: UNKNOWN_RUN_REFUSAL };
  const outcome = await ports.process(input.runId, "staff-console");
  ports.revalidate("/delegations");
  ports.revalidate("/dashboard");
  const run = await ports.load(input.runId);
  if (run) ports.revalidate(`/project/${run.projectId}`);
  if (!outcome.claimed) {
    return { ok: false, error: CLAIM_REFUSALS[outcome.code ?? ""] ?? CLAIM_UNKNOWN_REFUSAL };
  }
  if (!run) return { ok: false, error: RELOAD_REFUSAL };
  if (!outcome.completed && outcome.code === "retry") {
    return {
      ok: false,
      error: `The run stopped before finishing and is queued for another attempt. Recorded reason: ${run.errorDetail || "unknown"}`,
    };
  }
  if (!outcome.completed && outcome.code === "failed") {
    return {
      ok: false,
      error: `The run failed and its attempts are exhausted. Recorded reason: ${run.errorDetail || "unknown"}`,
    };
  }
  return { ok: true, data: run };
}

/**
 * Human approval for a durable run. Only records the decision through the existing interrupt;
 * the pipeline's refusal text crosses the boundary verbatim.
 */
export async function decideDelegation<R extends DelegationRun>(
  input: DelegationDecisionInput,
  staffSession: boolean,
  enabled: boolean,
  ports: DelegationPorts<R>,
): Promise<ActionResult<R>> {
  if (!staffSession) return { ok: false, error: DECIDE_SESSION_REFUSAL };
  if (!enabled) return { ok: false, error: PROJECT_DELEGATION_DISABLED };
  if (input?.decision !== "approved" && input?.decision !== "rejected") {
    return { ok: false, error: DECISION_REFUSAL };
  }
  const result = await ports.resume({ runId: input.runId, decision: input.decision, note: input.note });
  if (!result.ok) return { ok: false, error: result.error };
  ports.revalidate("/delegations");
  ports.revalidate("/dashboard");
  return { ok: true, data: result.run };
}
