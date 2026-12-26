/**
 * Delegation dispatch contract (extracted from `dispatch.ts`): fan-out
 * bounds, dispatch/result types, rank policy and the budget hook.
 */
import { aiChildTimeoutMs } from "@/platform/config/ai";
import { rankLevel, type Rank } from "@/shared/rank";
import { DELEGATION_RAW_MAX_BYTES, parseDelegationFindings, type DelegationFindings } from "./contracts";
import {
  DELEGATION_REFUSAL_MAX_CHARS,
  resolveDelegationPrincipal,
  type DelegationChildDTO,
  type DelegationRefusalCode,
} from "./identity";
import type { DelegationExecutor, DelegationExecutorInput } from "./dispatch-executor";

export const MAX_FANOUT_CHILDREN = 8;
/** Reviewer-role fan-in (Architecture / DevSecOps / SQA). */

export const MAX_REVIEWER_CHILDREN = 3;
/** Provider calls in flight at once. Two keeps a request's spend and burst bounded. */

export const MAX_CONCURRENT_CHILDREN = 2;
/** One bounded inference per child in 3B; the budget hook is a 3E seam. */

export const MAX_MODEL_CALLS_PER_CHILD = 1;
/**
 * Default wall-clock bound on *waiting* for one child — above the provider's transport timeout
 * so a slow provider first shows as a `timeout` in `ai_calls` (P-13). Effective value resolves
 * via `aiChildTimeoutMs()` (`AI_CHILD_TIMEOUT_MS`, floor = transport + 5 s); this stays the default.
 */

export const CHILD_TIMEOUT_MS = 45_000;
/** Inherited from the 3A substrate; asserted here so the two cannot drift. */
export { DELEGATION_RAW_MAX_BYTES };

/* ------------------------------------------------------------- outcomes */

/** Admission failures — the whole batch is refused and no child is dispatched. */

export type DelegationDispatchRefusalCode =
  | DelegationRefusalCode
  | "oversized"
  | "recursion_refused"
  | "rank_refused"
  | "too_many_children";

/** Per-child outcomes after admission. A child that fails after admission never fails the batch. */

export type DelegationChildOutcomeCode =
  | "completed"
  | "timeout"
  | "provider_error"
  | "no_key"
  | "findings_refused"
  | "budget_exhausted";

export interface DelegationChildOutcome {
  childAgentId: number;
  /** DB-resolved identity at admission; never from model output. */
  name: string;
  rank: Rank;
  /** `completed` is the only outcome that carries findings. */
  code: DelegationChildOutcomeCode;
  /** The bounded refusal message for a refused/failed child, always ≤300 chars. */
  message: string | null;
  /** Bounded, redacted, schema-validated findings — or null when the child produced none. */
  findings: DelegationFindings | null;
  /** True when the child's payload had to be trimmed to fit the caps. */
  truncated: boolean;
  /** Model label from the child's own slot, for provenance. */
  modelLabel: string | null;
  modelCalls: number;
  latencyMs: number;
  timedOut: boolean;
}

export type DelegationDispatchResult =
  | {
      ok: true;
      projectId: number;
      depth: number;
      /** Children in admitted order. Always the full requested set: no partial dispatch. */
      children: DelegationChildOutcome[];
      /** True when at least one child produced validated findings. */
      anyCompleted: boolean;
      totalModelCalls: number;
    }
  | { ok: false; code: DelegationDispatchRefusalCode; message: string; projectId: number | null };

/* --------------------------------------------------------------- inputs */

export interface DelegationDispatchChild {
  agentId: number;
  /** The task brief only. Server-resolved; never the parent transcript or another child's facts. */
  brief: string;
}

export interface DelegationDispatchInput {
  projectId: number;
  children: readonly DelegationDispatchChild[];
  /**
   * Dispatch depth. `0` is a root dispatch from a parent surface. Anything else is a
   * grandchild: 3A keeps no chain state, so the guard lives here (plan D-B1).
   */
  depth: number;
  /** Existing `AI_CALL_WORKFLOWS` label; no new vocabulary is introduced in 3B. */
  workflow: "meeting" | "sdlc_report";
  /**
   * The dispatching surface's own rank, used only by `rankPolicy`. Server-resolved from the
   * caller/author identity; never from request input.
   */
  parentRank?: Rank | null;
  /** Server-side executor. Tests inject a fake; production uses `callProvider`. */
  executor?: DelegationExecutor;
  /** Optional rank-direction predicate, applied to every child at admission (plan D-B2). */
  rankPolicy?: DelegationRankPolicy;
  /** Per-child model-call budget hook. 3E replaces the default. */
  budget?: DelegationBudgetHook;
  /** Per-child wall-clock bound. Defaults to `CHILD_TIMEOUT_MS`. */
  timeoutMs?: number;
  /** Per-batch child cap. Defaults to `MAX_FANOUT_CHILDREN`. */
  maxChildren?: number;
  /** Concurrency cap. Defaults to `MAX_CONCURRENT_CHILDREN`. */
  concurrency?: number;
}



/**
 * The rank-direction policy. Returns `null` to admit the child, or a bounded reason to refuse.
 * The dispatcher implements the predicate the owner approves; it does not invent one (D-B2).
 */

export type DelegationRankPolicy = (input: {
  parentRank: Rank | null;
  child: DelegationChildDTO;
  /** Convenience: `rankLevel(child.rank)`. */
  childLevel: number;
  parentLevel: number | null;
}) => string | null;

export interface DelegationBudgetHook {
  /** Whether this child has already exhausted its model-call allowance. */
  isExhausted(childAgentId: number): boolean;
  /** Called once per model call actually made for the child. */
  recordModelCall(childAgentId: number): void;
  /** Optional hard cap; when absent the hook's answer is authoritative. */
  maxCallsPerChild?: number;
}

/** Default budget hook: unlimited. 3E supplies the ledger-backed implementation. */

export const unlimitedBudgetHook: DelegationBudgetHook = {
  isExhausted: () => false,
  recordModelCall: () => undefined,
};

/* ------------------------------------------------------------ refusal text */

/**
 * Fixed refusal messages. Bounded and content-free: a refusal never echoes input, a child
 * name, a secret, or zod issue text (the 3A discipline, `identity.ts:36-45`).
 */
