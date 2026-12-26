import "server-only";

/**
 * `sdlc.delegate.plan` — the CTO's chat turn hands a bounded plan to the delivery team.
 *
 * Issue #13: `POST /api/chat` had no fan-out at all. Everything orchestration-shaped in this
 * repository is reachable from a UI control or a harness entry point, so a CTO chat turn could
 * describe a plan but never dispatch one. This tool is the missing edge, and it is deliberately
 * as thin as it can be:
 *
 *   resolveDelegationPrincipal → buildDelegationContext → dispatchDelegation
 *
 * It adds **no** fan-out logic, no retry, no queue and no second orchestrator. Every bound
 * (`MAX_FANOUT_CHILDREN`, `MAX_CONCURRENT_CHILDREN`, `CHILD_TIMEOUT_MS`,
 * `MAX_DEEPAGENT_SPECIALISTS`) and every typed refusal stays exactly where the harness already
 * enforces it. The tool's whole job is to *not lose* a refusal: it maps the dispatcher's typed
 * code onto a bounded sentence and returns it verbatim, instead of retrying or truncating.
 *
 * Admission is all-or-nothing inside `dispatchDelegation`, so there is no partial dispatch here
 * either: a nine-child plan is refused `too_many_children` and nothing runs.
 *
 * ## Authority
 *
 * A plan grants nothing. Children are advisory: their findings are validated data, never an
 * approval, a gate decision, a phase move or a write. Writes keep going through the tool
 * approval ingress and the gate path — the `approval: "policy"` declaration below means the
 * *plan dispatch* waits for an operator, and it is not a substitute for that path.
 *
 * ## Capability flag
 *
 * The tool is registered under `capability: "delegation"`, which `decide()` refuses unless
 * `TOOL_DELEGATION_ENABLED=1`. It *also* checks `delegationEnabled()` (the
 * `SDLC_DELEGATION_ENABLED` master gate, exact literal `"true"`). With the delegation gate off
 * the tool is therefore not advertised by the in-process MCP server, is absent from
 * `resolveAvailableChatTools`, and — defence in depth — refuses `disabled` if a caller somehow
 * reaches it anyway.
 */

import { defineTool } from "@/ai/tools/define-tool";
import { delegatePlanInput, projectDelegationWireSchema, DELEGATE_PLAN_MAX_BRIEF_CHARS, type DelegatePlanInput } from "@/ai/tools/adapters/delegation-input";
import { isRank, rankLevel } from "@/shared/rank";;
import { delegationPrecheckAgent, requireDispatchAuthority } from "@/features/tooling";
import {dispatchDelegation, MAX_FANOUT_CHILDREN, type DelegationChildOutcome, type DelegationDispatchResult} from "@/features/delegation/server/dispatch-actions";
import {delegationEnabled} from "@/platform/config/delegation-flags";
import { aiChildTimeoutMs } from "@/platform/config/ai";
import { MAX_DEEPAGENT_SPECIALISTS } from "@/platform/ai/report-guard";
import {
  eraseRegisteredTool,
  type RegisteredTool,
  type RegisteredToolEntry,
} from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";

/* ------------------------------------------------------------------ bounds */

/** One brief per child. The harness also bounds the brief itself
 *  (`DELEGATION_BRIEF_MAX_BYTES`); this stops an oversized plan before admission. */
export { DELEGATE_PLAN_MAX_BRIEF_CHARS };
/** Plan items are capped by the harness; mirrored here so a bad plan never reaches it. */
export const DELEGATE_PLAN_MAX_CHILDREN = MAX_FANOUT_CHILDREN;
/** Result cap: 8 children × a bounded finding summary each. */
export const DELEGATE_PLAN_MAX_RESULT_BYTES = 48_000;

/**
 * The wall-clock budget for one dispatch. `dispatchDelegation` runs children two at a time and
 * abandons each after the resolved per-child budget (`aiChildTimeoutMs()`, default
 * `CHILD_TIMEOUT_MS`), so the worst admitted case is `ceil(8 / 2) × child` before the last
 * child is *abandoned*. The orchestrator's own timer is what this constant bounds; it must sit
 * above the dispatcher's worst case or a legitimate dispatch would be killed mid-flight by a
 * timeout that belongs to the tool, not the harness. Resolved once at registration, so raising
 * `AI_CHILD_TIMEOUT_MS` scales the tool budget with it.
 */
export const DELEGATE_PLAN_TIMEOUT_MS =
  Math.ceil(DELEGATE_PLAN_MAX_CHILDREN / 2) * aiChildTimeoutMs() + 30_000;

/* --------------------------------------------------------------- refusal mapping */

/**
 * The typed refusals this path can surface, as the sentence the model is given. The harness's
 * own message is used wherever it exists (`dispatchDelegation` returns one); the extra rows
 * cover the checks that happen in *this* module before the dispatcher is called.
 *
 * Deliberately a flat record rather than a retry table: nothing here advises the model to try
 * again with a different shape, because a refused plan must reach the human unchanged.
 */
export const DELEGATE_PLAN_REFUSAL_HINTS: Record<string, string> = {
  disabled: "Delegation is off for this workspace; the plan was not dispatched.",
  validation: "The plan was not valid; nothing was dispatched.",
  unknown_agent: "One of the children is not a known bot; the whole plan was refused.",
  retired_agent: "One of the children is retired; the whole plan was refused.",
  non_member: "One of the children is not staffed on this project; the whole plan was refused.",
  unknown_rank: "One of the children has an unknown rank; the whole plan was refused.",
  oversized: "One brief is too long; the whole plan was refused.",
  recursion_refused: "A delegated child may not delegate again.",
  rank_refused: "One child may not be delegated to from the CTO's rank; the whole plan was refused.",
  too_many_children: `A plan may hold at most ${MAX_FANOUT_CHILDREN} children; nothing was dispatched.`,
  authority: "Only a CTO-rank bot on this project may dispatch a plan.",
  "phase-active": "The project has an active phase gate; the plan waits until it settles.",
  "project-archived": "The project is archived; nothing was dispatched.",
  "same-model-slot": "A reviewer already shares the author's model slot, so the plan cannot be graded.",
};

/** Per-child outcome codes that a caller should see without digging into the payload. */
const CHILD_OUTCOME_NOTES: Record<string, string> = {
  timeout: `A child was abandoned after ${aiChildTimeoutMs() / 1000}s; the turn continues with the children that answered.`,
  no_key: "A child has no provider key configured, so it produced no findings.",
  provider_error: "A child's provider call failed; its findings are absent.",
  findings_refused: "A child's payload was not valid findings and was discarded.",
  budget_exhausted: "A child had exhausted its model-call budget.",
};

/* ------------------------------------------------------------------- parsing */

/* ------------------------------------------------------------------ authority */

/* -------------------------------------------------------------------- result */

/** What the model gets back. Bounded, typed, and never the children's raw model text. */
export interface DelegatePlanResult {
  status: "dispatched" | "refused";
  projectId: number | null;
  /** Present when `status === "refused"`: the harness's typed code, verbatim. */
  code?: string;
  /** A bounded sentence: the harness's own refusal message, unchanged. */
  message: string;
  /** Optional plain-English gloss of `code`; empty when the harness already said it. */
  hint?: string;
  /** Per-child outcomes. `findings` are validated data, never an approval. */
  children: {
    agentId: number;
    name: string;
    code: string;
    timedOut: boolean;
    latencyMs: number;
    truncated: boolean;
    findings: { summary: string; severity: string | null }[];
    note: string | null;
  }[];
  anyCompleted: boolean;
  totalModelCalls: number;
  /** Always false: a plan cannot approve, complete or advance anything. */
  advisoryOnly: true;
}

const MAX_SUMMARY_CHARS = 400;

function summarizeFindings(outcome: DelegationChildOutcome): DelegatePlanResult["children"][number]["findings"] {
  const findings = outcome.findings?.findings ?? [];
  return findings.slice(0, 5).map((finding) => ({
    summary: finding.summary.slice(0, MAX_SUMMARY_CHARS),
    severity: typeof finding.severity === "string" ? finding.severity : null,
  }));
}

function mapOutcome(outcome: DelegationChildOutcome): DelegatePlanResult["children"][number] {
  return {
    agentId: outcome.childAgentId,
    name: outcome.name,
    code: outcome.code,
    timedOut: outcome.timedOut,
    latencyMs: outcome.latencyMs,
    truncated: outcome.truncated,
    findings: summarizeFindings(outcome),
    note: CHILD_OUTCOME_NOTES[outcome.code] ?? outcome.message,
  };
}

function refused(result: Extract<DelegationDispatchResult, { ok: false }>): DelegatePlanResult {
  return {
    status: "refused",
    projectId: result.projectId,
    // The dispatcher's code and message are surfaced unchanged; `hint` (if the surface wants to
    // explain it) is derived from the same table and never replaces the harness's sentence.
    code: result.code,
    message: result.message,
    children: [],
    anyCompleted: false,
    totalModelCalls: 0,
    advisoryOnly: true,
    hint: DELEGATE_PLAN_REFUSAL_HINTS[result.code] ?? "",
  };
}

/**
 * An admission refusal raised by this module (authority, archived project) rendered as a
 * result. `code` is a stable lowercase token so the model and the audit line agree.
 */
export const DELEGATE_PLAN_ADMISSION_CODES = ["authority", "phase-active", "project-archived"] as const;
export type DelegatePlanAdmissionCode = (typeof DELEGATE_PLAN_ADMISSION_CODES)[number];

function admissionCodeFor(error: unknown): DelegatePlanAdmissionCode {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("archived")) return "project-archived";
  return "authority";
}

function deniedAdmission(projectId: number | null, error: unknown): DelegatePlanResult {
  const code = admissionCodeFor(error);
  return {
    status: "refused",
    projectId,
    code,
    message: error instanceof Error ? error.message.slice(0, 300) : "The plan was refused.",
    hint: DELEGATE_PLAN_REFUSAL_HINTS[code] ?? "",
    children: [],
    anyCompleted: false,
    totalModelCalls: 0,
    advisoryOnly: true,
  };
}

/* --------------------------------------------------------------------- tool */

export const delegatePlanTool: RegisteredTool<DelegatePlanInput, DelegatePlanResult> = defineTool({
  name: "sdlc.delegate.plan",
  version: 1,
  description:
    `Ask up to ${MAX_FANOUT_CHILDREN} staffed team members for one bounded advisory review each. Advisory only: a plan never approves or advances a phase.`,
  input: delegatePlanInput,
  projectWireSchema: projectDelegationWireSchema,
  capability: "delegation",
  // The registry's closed vocabulary is `read | write | destructive` (`contracts.ts`), so the
  // issue's "medium" maps to `write`: the lowest risk that can carry an approval requirement.
  // A plan writes no business row itself, but it spends up to eight children's model calls, and
  // in this harness "spends on the operator's behalf" is a write-class decision.
  risk: "write",
  // Approval is required for the dispatch, not for a child's write: children hold no write
  // authority at all. A child that *would* write keeps going through the tool approval ingress
  // and the gate path, exactly as before. `policy` (rather than `required`) keeps `decide()`
  // authoritative, so an `operator_direct` CTO chat still passes its own challenge gate.
  approval: "policy",
  timeoutMs: DELEGATE_PLAN_TIMEOUT_MS,
  maxResultBytes: DELEGATE_PLAN_MAX_RESULT_BYTES,
  async authorize(rawArgs, principal) {
    // Principal-level precheck (`args === undefined`) is what advertisement uses: a bot that can
    // never dispatch must never see the tool.
    try {
      if (principal.agentId === null) return { ok: false, reason: "A requesting bot is required." };
      const agent = await delegationPrecheckAgent(principal.agentId);
      if (!agent || !isRank(agent.rank) || agent.rank !== "cto") {
        return { ok: false, reason: "Only a CTO-rank bot may dispatch a delegation plan." };
      }
      if (rawArgs === undefined) return { ok: true };
      await requireDispatchAuthority(principal.agentId, delegatePlanTool.parseInput(rawArgs).projectId);
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        reason: error instanceof ToolExecutionError
          ? error.message
          : "The requesting bot is not allowed to dispatch a delegation plan.",
      };
    }
  },
  async execute(args, context) {
    if (!delegationEnabled()) {
      // Not reachable through the advertised path (it is hidden when the gate is off); kept so
      // a direct caller cannot bypass the master gate.
      return refused({ ok: false, code: "disabled", message: "Delegation is disabled.", projectId: args.projectId });
    }

    // Admission-level checks answer with a *result*, never an exception: the model must read the
    // typed refusal and relay it, exactly like a dispatcher refusal. Throwing here would turn a
    // refusal into a tool failure, which is a different (and less useful) contract.
    let actor: { id: number; name: string };
    try {
      actor = await requireDispatchAuthority(context.principal.agentId, args.projectId);
    } catch (error) {
      return deniedAdmission(args.projectId, error);
    }

    let result: DelegationDispatchResult;
    try {
      result = await dispatchDelegation({
        projectId: args.projectId,
        children: args.children,
        // A chat turn is always a root dispatch: a delegated child may not delegate again.
        depth: 0,
        workflow: args.workflow,
        parentRank: "cto",
        // Rank direction for a CTO plan: the CTO may delegate to its own rung and below
        // (CFO/COO peers, directors, managers, staff). Only the rung above it — the owner-CEO —
        // is out of reach, and self-delegation is refused. Anything stricter would contradict
        // `rankLevel` (cto === cfo === coo === 2). Admission still verifies every child against
        // `project_members` afterwards.
        rankPolicy: ({ child, parentLevel }) => {
          if (child.agentId === actor.id) return "a bot may not delegate to itself";
          if (parentLevel === null) return "the dispatching rank is unknown";
          if (rankLevel(child.rank) < parentLevel) return "a bot may not delegate upward";
          return null;
        },
      });
    } catch (error) {
      return deniedAdmission(args.projectId, error);
    }

    if (!result.ok) return refused(result);
    return {
      status: "dispatched",
      projectId: result.projectId,
      message: `${result.children.length} child${result.children.length === 1 ? "" : "ren"} answered as advisory input; a plan never approves or advances a phase.`,
      children: result.children.map(mapOutcome),
      anyCompleted: result.anyCompleted,
      totalModelCalls: result.totalModelCalls,
      advisoryOnly: true,
    };
  },
});

/**
 * There is deliberately **one** plan tool. `MAX_DEEPAGENT_SPECIALISTS = 3` remains the ceiling
 * for the specialist path that already exists (the DeepAgents report graph); this constant
 * documents the relationship so a future reader does not add a second plan tool "for symmetry".
 */
export const DELEGATE_PLAN_SPECIALIST_CEILING = MAX_DEEPAGENT_SPECIALISTS;

export const DELEGATION_TOOLS: RegisteredToolEntry[] = [eraseRegisteredTool(delegatePlanTool)];
