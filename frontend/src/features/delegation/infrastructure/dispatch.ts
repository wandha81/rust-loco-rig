import "server-only";

/**
 * Phase 3 CR-3B (issue #20): the bounded, **synchronous** parent dispatcher.
 *
 * This is the only entry point for fan-out in the SDLC harness. It does three things and
 * nothing else:
 *
 * 1. **Admission is all-or-nothing.** Every child is re-verified against the database
 *    (`agents` ⋈ `project_members` ⋈ active `projects`) *before* any child runs. One refusal
 *    fails the whole batch, so a caller can never end up with a fan-out in which some
 *    children were authorized and others were not (issue #20: "no partial dispatch").
 * 2. **Execution is bounded.** A child count cap, a concurrency cap, a per-child wall-clock
 *    bound and a per-child model-call budget. The budget is an *injected hook*: CR-3B ships a
 *    no-op default and CR-3E replaces it. No pricing, ledger, breaker or cost table lives here.
 * 3. **Only validated findings cross back.** The child's raw model text never leaves this
 *    module: it goes straight into `parseDelegationFindings`, and the caller receives the
 *    bounded, redacted, schema-validated value plus per-child provenance.
 *
 * Deliberately absent (T-12, fire-and-forget ban): there is no `launch*`, `enqueue*`,
 * `start*Detached`, detached timer, or promise returned before the children settle. The
 * `timeoutMs` bound *abandons waiting* for a child; it cannot cancel the provider request,
 * because `callProvider` owns the only `AbortSignal` (30 s) and takes no signal argument
 * (plan finding P-13). A child that is abandoned may still finish server-side and write its
 * own `ai_calls` row afterwards (P-14) — this module therefore never retries, never reads a
 * late result, and writes nothing when a late settle arrives.
 */

import { aiChildTimeoutMs } from "@/platform/config/ai";
import { rankLevel, type Rank } from "@/shared/rank";;
import { emitDelegationAuditEvent } from "./audit";
import { buildDelegationContext } from "./context";
import { parseDelegationFindings } from "./contracts";
import { delegationEnabled } from "@/platform/config/delegation-flags";
import { DELEGATION_REFUSAL_MAX_CHARS, resolveDelegationPrincipal, type DelegationChildDTO } from "./identity";
import type { DelegationExecutor, DelegationExecutorInput } from "./dispatch-executor";
export type { DelegationExecutor, DelegationExecutorInput } from "./dispatch-executor";

/* ------------------------------------------------------------------ bounds */

/**
 * Bounds are exact-literal constants (D5/P-19): flags stay the two `SDLC_FANOUT_*` names, tests assert these values; only the per-child wall-clock resolves via `aiChildTimeoutMs()`.
 */
/** Children per batch. Matches `MAX_INVITEES` in `meetings.ts`; reviewer fan-in uses 3. */
import { DelegationChildOutcome, DelegationDispatchInput, DelegationDispatchRefusalCode, DelegationDispatchResult, MAX_CONCURRENT_CHILDREN, MAX_FANOUT_CHILDREN, unlimitedBudgetHook } from "./dispatch-contract";
import { runChild } from "./dispatch-child";
export {
  MAX_FANOUT_CHILDREN,
  MAX_REVIEWER_CHILDREN,
  MAX_CONCURRENT_CHILDREN,
  MAX_MODEL_CALLS_PER_CHILD,
  CHILD_TIMEOUT_MS,
  unlimitedBudgetHook,
} from "./dispatch-contract";
export type {
  DelegationDispatchRefusalCode,
  DelegationChildOutcomeCode,
  DelegationChildOutcome,
  DelegationDispatchResult,
  DelegationDispatchChild,
  DelegationDispatchInput,
  DelegationRankPolicy,
  DelegationBudgetHook,
} from "./dispatch-contract";

const refusalMessages: Record<DelegationDispatchRefusalCode, string> = {
  disabled: "Delegation is disabled.",
  validation: "Invalid delegation input.",
  unknown_agent: "The requested child agent does not exist.",
  retired_agent: "The requested child agent is retired.",
  non_member: "The requested child agent is not an active member of this project.",
  unknown_rank: "The requested child agent has an unknown rank.",
  oversized: "The delegation brief exceeds the allowed size.",
  recursion_refused: "A delegated child may not delegate again.",
  rank_refused: "The requested child may not be delegated to from this rank.",
  too_many_children: "Too many delegated children were requested at once.",
};

export const DELEGATION_DISPATCH_REFUSAL_CODES = Object.keys(refusalMessages) as DelegationDispatchRefusalCode[];

const refuse = (
  code: DelegationDispatchRefusalCode,
  projectId: number | null,
): DelegationDispatchResult => {
  const message = refusalMessages[code].slice(0, DELEGATION_REFUSAL_MAX_CHARS);
  emitDelegationAuditEvent("sdlc.delegation.dispatch_refused", { code, projectId });
  return { ok: false, code, message, projectId };
};

/* ------------------------------------------------------------- the system prompt */

export async function dispatchDelegation(input: DelegationDispatchInput): Promise<DelegationDispatchResult> {
  // 1. Gate first: the disabled path must not touch the database at all.
  if (!delegationEnabled()) return refuse("disabled", null);

  // 2. Shape validation, before any child is resolved.
  if (!input || !Number.isSafeInteger(input.projectId) || input.projectId <= 0) return refuse("validation", null);
  const projectId = input.projectId;
  if (!Array.isArray(input.children) || input.children.length === 0) return refuse("validation", projectId);
  const depth = input.depth;
  if (!Number.isSafeInteger(depth) || depth < 0) return refuse("validation", projectId);
  const maxChildren = input.maxChildren ?? MAX_FANOUT_CHILDREN;
  const concurrency = Math.max(1, Math.min(input.concurrency ?? MAX_CONCURRENT_CHILDREN, maxChildren));
  const timeoutMs = input.timeoutMs ?? aiChildTimeoutMs();
  if (!Number.isSafeInteger(maxChildren) || maxChildren < 1) return refuse("validation", projectId);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) return refuse("validation", projectId);

  const seen = new Set<number>();
  for (const child of input.children) {
    if (!child || !Number.isSafeInteger(child.agentId) || child.agentId <= 0) return refuse("validation", projectId);
    if (typeof child.brief !== "string" || child.brief.includes("\0")) return refuse("validation", projectId);
    if (seen.has(child.agentId)) return refuse("validation", projectId);
    seen.add(child.agentId);
  }
  if (input.children.length > maxChildren) return refuse("too_many_children", projectId);

  // 3. Recursion guard (T-1). A child never receives this module, and a nested call is refused
  //    even if a future refactor hands it one.
  if (depth !== 0) return refuse("recursion_refused", projectId);

  // 4. Membership, retirement and rank for EVERY child before ANY child runs.
  const resolved: DelegationChildDTO[] = [];
  for (const child of input.children) {
    const identity = await resolveDelegationPrincipal({ projectId, childAgentId: child.agentId });
    if (!identity.ok) {
      // All-or-nothing: the batch is refused, indistinguishable from a single bad child.
      return refuse(identity.code, projectId);
    }
    resolved.push(identity.child);
  }

  // 5. Rank direction, still before execution (D-B2 consumes the owner's policy).
  if (input.rankPolicy) {
    const parentRank = input.parentRank ?? null;
    const parentLevel = parentRank === null ? null : rankLevel(parentRank);
    for (const child of resolved) {
      const reason = input.rankPolicy({
        parentRank,
        child,
        childLevel: rankLevel(child.rank),
        parentLevel,
      });
      if (reason) {
        emitDelegationAuditEvent("sdlc.delegation.rank_refused", {
          childAgentId: child.agentId,
          projectId,
          reason: reason.slice(0, 120),
        });
        return refuse("rank_refused", projectId);
      }
    }
  }

  // 6. Build each child's isolated context (brief + rank-visible context + own skills only).
  const prepared: { child: DelegationChildDTO; brief: string; contextBlock: string }[] = [];
  for (const child of resolved) {
    const brief = input.children.find((entry) => entry.agentId === child.agentId)!.brief;
    const built = await buildDelegationContext({ projectId, childAgentId: child.agentId, brief });
    if (!built.ok) return refuse(built.code, projectId);
    prepared.push({ child, brief, contextBlock: built.value.promptBlock });
  }

  emitDelegationAuditEvent("sdlc.delegation.dispatch_started", {
    projectId,
    children: prepared.length,
    concurrency,
    workflow: input.workflow,
  });

  // 7. Execute with bounded concurrency, each child bounded by the wall clock.
  // Imported lazily: `dispatch-executor` reaches `@/lib/ai` → `ai-calls` → `@/db`, which caches
  // the libSQL client at first import. Keeping that edge out of this module's static graph is
  // what lets tests and the operator CLI import the dispatcher before a database exists (F-3A-1).
  const executor = input.executor ?? (await import("./dispatch-executor")).callProviderExecutor;
  const budget = input.budget ?? unlimitedBudgetHook;
  const outcomes: DelegationChildOutcome[] = new Array(prepared.length);
  let cursor = 0;
  let totalModelCalls = 0;

  const runOne = async (index: number): Promise<void> => {
    const { child, contextBlock } = prepared[index];
    outcomes[index] = await runChild({ child, contextBlock, executor, budget, timeoutMs, workflow: input.workflow, projectId });
    totalModelCalls += outcomes[index].modelCalls;
  };

  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= prepared.length) return;
      await runOne(index);
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, prepared.length) }, () => worker()));

  const anyCompleted = outcomes.some((outcome) => outcome.code === "completed");
  emitDelegationAuditEvent("sdlc.delegation.dispatch_completed", {
    projectId,
    children: outcomes.length,
    completed: outcomes.filter((outcome) => outcome.code === "completed").length,
    failed: outcomes.filter((outcome) => outcome.code !== "completed").length,
    modelCalls: totalModelCalls,
    workflow: input.workflow,
  });

  return { ok: true, projectId, depth, children: outcomes, anyCompleted, totalModelCalls };
}

/* ------------------------------------------------------------ one child */

