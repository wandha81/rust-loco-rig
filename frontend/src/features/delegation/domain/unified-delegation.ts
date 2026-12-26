import type { DelegationPhase, DeliveryMode } from "./lifecycle";

/**
 * Unified delegation domain (ADR-0030 W1–W6, mermaid RIMORA-v1.3): pure routing,
 * breaker, seal, and policy-as-code rules for the StateGraph. No DB, no LLM, no clock —
 * every function is deterministic and unit-testable, and none of them can approve,
 * execute, or seal anything by itself. The graph nodes call these; persistence and the
 * existing CAS lifecycle transition remain in the infrastructure layer.
 *
 * Gate naming: the mermaid's Gate1/Gate2/Gate3 are mapped onto the repo's existing
 * PH01–PH08 lifecycle gates (ADR-0023) rather than introducing a second gate system:
 *   mermaid Gate1 (feasibility)  -> PH01 gate      mermaid Gate2 (design+TDD contract) -> PH03 gate
 *   mermaid ShellGate            -> PH04 shell sub-gate (recorded in the ledger, not a phase)
 *   mermaid Gate3 (release)      -> PH05 gate      mermaid ChangeGate -> PH07 gate
 *   mermaid DocSeal1/2/3         -> seals at PH01/PH03/PH05 approvals
 */

export type SupervisorContextId = "S1" | "S2" | "S3" | "S4" | "S5";

/** Five isolated supervisor invocation contexts (Consolidated Supervisor Service). */
export const SUPERVISOR_CONTEXT_FOR_PHASE: Readonly<Record<DelegationPhase, SupervisorContextId>> = Object.freeze({
  PH01: "S1", PH02: "S1", PH03: "S2", PH04: "S4", PH05: "S3", PH06: "S5", PH07: "S5", PH08: "S5",
});

export type GraphNodeKind = "llm" | "policy" | "hitl" | "router" | "seal" | "adapter" | "supervisor";

export interface GraphNodeSpec {
  /** Mermaid node id (PH04-S4BLD etc.) — the catalogue is the auditable graph contract. */
  id: string;
  phase?: DelegationPhase;
  kind: GraphNodeKind;
  /** True when the node stops at LangGraph interrupt() for a human decision. */
  hitl?: boolean;
}

export const UNIFIED_NODE_CATALOGUE: readonly GraphNodeSpec[] = Object.freeze([
  { id: "PH01-S1INT", phase: "PH01", kind: "llm" },
  { id: "PH02-S2CHR", phase: "PH02", kind: "llm" },
  { id: "SUP-S1", phase: "PH01", kind: "supervisor" },
  { id: "PH03-S2DSN", phase: "PH03", kind: "llm" },
  { id: "TDD-SPEC", phase: "PH03", kind: "llm" },
  { id: "SUP-S2", phase: "PH03", kind: "supervisor" },
  { id: "PH04-IN", phase: "PH04", kind: "policy" },
  { id: "RED-GATE", phase: "PH04", kind: "policy" },
  { id: "PH04-S4EXP", phase: "PH04", kind: "llm" },
  { id: "PH04-S4BLD", phase: "PH04", kind: "llm" },
  { id: "TAMPER-GUARD", phase: "PH04", kind: "policy" },
  { id: "MUTATION-POLICY", phase: "PH04", kind: "policy" },
  { id: "CMD-POLICY", phase: "PH04", kind: "policy" },
  { id: "PH04-S4SHL", phase: "PH04", kind: "hitl", hitl: true },
  { id: "SANDBOX-RUNNER", phase: "PH04", kind: "adapter" },
  { id: "PH05-S3QAL", phase: "PH05", kind: "llm" },
  { id: "QA-POLICY", phase: "PH05", kind: "policy" },
  { id: "DEFECT-CLASSIFY", phase: "PH05", kind: "policy" },
  { id: "SUP-S3", phase: "PH05", kind: "supervisor" },
  { id: "PH06-S4OPS", phase: "PH06", kind: "adapter" },
  { id: "PH07-S4MON", phase: "PH07", kind: "adapter" },
  { id: "EVENT-CLASSIFY", phase: "PH07", kind: "policy" },
  { id: "PH07-INC", phase: "PH07", kind: "llm" },
  { id: "EMERG-GATE", phase: "PH07", kind: "hitl", hitl: true },
  { id: "SUP-S5", phase: "PH07", kind: "supervisor" },
  { id: "PH08-S1HND", phase: "PH08", kind: "adapter" },
  { id: "HOLD-REMEDIATE", kind: "policy" },
  { id: "CTX-BROKER", kind: "policy" },
  { id: "SEAL-INGEST", kind: "seal" },
  { id: "APPROVAL-LEDGER", kind: "policy" },
]);

/* ---------------------------------- Breaker ladders (W4/W6) ---------------------------------- */

export type BreakerKind = "code" | "qa" | "defect" | "tuning";
export type BreakerRoute = "retry_owner" | "supervisor" | "hold_risk";

/**
 * Breaker ladders from the mermaid. `consecutiveFailures` counts TODAY's loop failures
 * including the current one (callers increment the persisted T0b counter first):
 * code 1-2 -> coder, 3 -> supervisor, 4+ -> hold; qa 1-2 -> QA lead, 3+ -> hold;
 * defect 1-2 -> pin & redeliver, 3+ -> hold; tuning 1-2 -> apply, 3 -> supervisor, 4+ -> hold.
 */
export function breakerRoute(kind: BreakerKind, consecutiveFailures: number): BreakerRoute {
  const count = Number.isSafeInteger(consecutiveFailures) && consecutiveFailures > 0 ? consecutiveFailures : 1;
  switch (kind) {
    case "code": return count >= 4 ? "hold_risk" : count === 3 ? "supervisor" : "retry_owner";
    case "qa": return count >= 3 ? "hold_risk" : "retry_owner";
    case "defect": return count >= 3 ? "hold_risk" : "retry_owner";
    case "tuning": return count >= 4 ? "hold_risk" : count === 3 ? "supervisor" : "retry_owner";
  }
}

/* ------------------------------------- Defect routing (W3) ----------------------------------- */

export type DefectClass = "code" | "design" | "contract";

const CONTRACT_TERMS = ["contract", "acceptance", "schema mismatch", "test suite", "sealed test", "spec ambiguity", "sha-256", "sha256"];
const DESIGN_TERMS = ["design", "architecture", "adr", "requirement", "workflow", "scope"];

/** Classifier runs BEFORE the breaker (W3): code -> PH04, design -> PH03, contract -> Gate2/PH03 gate. */
export function classifyDefect(input: { summary?: string; source?: string }): DefectClass {
  const text = `${input.source ?? ""} ${input.summary ?? ""}`.toLowerCase().slice(0, 2000);
  if (CONTRACT_TERMS.some((term) => text.includes(term))) return "contract";
  if (DESIGN_TERMS.some((term) => text.includes(term))) return "design";
  return "code";
}

export function defectRoute(defectClass: DefectClass, failures: number): "PH04" | "PH03" | "PH03_GATE" | "HOLD" {
  if (breakerRoute("defect", failures) === "hold_risk") return "HOLD";
  return defectClass === "code" ? "PH04" : defectClass === "design" ? "PH03" : "PH03_GATE";
}

/* ---------------------------------------- Ops events (W2/W6) --------------------------------- */

export type OpsEventClass = "incident" | "emergency" | "tuning" | "change" | "closure" | "steady";

export function classifyOpsEvent(input: { kind?: string; summary?: string }): OpsEventClass {
  const text = `${input.kind ?? ""} ${input.summary ?? ""}`.toLowerCase().slice(0, 2000);
  if (/\b(outage|incident|sev|down|breach|security)\b/.test(text)) return "incident";
  if (/\b(emergency|hotfix|urgent)\b/.test(text)) return "emergency";
  if (/\b(tuning|threshold|slo tweak|config tweak)\b/.test(text)) return "tuning";
  if (/\bclosure|close out\b/.test(text)) return "closure";
  if (/\b(change request|cr\b|enhancement)\b/.test(text)) return "change";
  return "steady";
}

/** CR budget guard (mermaid CRBreaker): policy constants, overridable only by server config. */
export const CR_POLICY = Object.freeze({ maxPerRelease: 5, maxPer30d: 10 });

export function crBudgetRoute(input: {
  risk: "low" | "high";
  crThisRelease: number;
  crLast30d: number;
  maxPerRelease?: number;
  maxPer30d?: number;
}): "PH04" | "PH02" | "HOLD" {
  const maxRelease = input.maxPerRelease ?? CR_POLICY.maxPerRelease;
  const max30 = input.maxPer30d ?? CR_POLICY.maxPer30d;
  if (input.crThisRelease >= maxRelease || input.crLast30d >= max30) return "HOLD";
  return input.risk === "high" ? "PH02" : "PH04";
}

/* ------------------------------------------- Seals ------------------------------------------- */

export type SealStatus = "DRAFT" | "SEALED" | "STALE" | "WAIVED";
export type ReSealScope = "tests_only" | "design" | "full";

export function resealScopeFor(reason: string): ReSealScope {
  const text = reason.toLowerCase();
  if (text.includes("design") || text.includes("contract")) return text.includes("contract") ? "full" : "design";
  return "tests_only";
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function extractSealedSuiteHash(evidenceReferences: readonly string[]): string | null {
  for (const ref of evidenceReferences) {
    const match = /sha256:([a-f0-9]{64})/i.exec(ref);
    if (match) return match[1].toLowerCase();
  }
  return null;
}

/**
 * MutationPolicy vs CmdPolicy (W6 — distinct policies): test edits are ALWAYS a
 * mutation-policy deny route (never the shell allowlist); shell commands route to the
 * allowlist check. Execution itself stays behind the sandbox adapter port.
 */
export function classifyCodingRequest(input: { editsTestFiles?: boolean; commandName?: string; allowlist?: readonly string[] }): "mutation_policy" | "shell_allowlisted" | "shell_gate" {
  if (input.editsTestFiles) return "mutation_policy";
  if (input.commandName && (input.allowlist ?? []).includes(input.commandName)) return "shell_allowlisted";
  return "shell_gate";
}

/** Delivery-mode -> ops workflow separation (W2): PH06+ runs in its own graph/thread. */
export function isOpsPhase(phase: DelegationPhase): boolean {
  return phase === "PH06" || phase === "PH07" || phase === "PH08";
}

export type { DelegationPhase, DeliveryMode };
