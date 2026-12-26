import type { WorkflowGraph, WorkflowNode, WorkflowNodeKind } from "./workflow-format";
export interface WorkflowTemplate {
  slug: string;
  name: string;
  description: string;
  category: string;
  graph: WorkflowGraph;
}

function node(id: string, label: string, kind: WorkflowNodeKind, x: number, y: number, detail?: string): WorkflowNode {
  return { id, type: "workflow", position: { x, y }, data: { label, kind, ...(detail ? { detail } : {}) } };
}
function edge(source: string, target: string, label?: string, animated = false, handles?: { sourceHandle?: string; targetHandle?: string }) {
  return { id: `${source}--${target}`, source, target, ...(label ? { label } : {}), ...(animated ? { animated: true } : {}), ...(handles ?? {}) };
}
const LEFT_LOOP = { sourceHandle: "source-left", targetHandle: "target-left" };

/** Display name of the unified delegation template (slug stays stable; seeded rows are renamed once). */
export const UNIFIED_DELEGATION_GRAPH_NAME = "UNIFIED DELEGATION GRAPH";
export const UNIFIED_DELEGATION_GRAPH_PREVIOUS_NAME = "Unified v1.3: TDD + RAG StateGraph + OTel BFF (ADR-0030)";

export const UNIFIED_DELEGATION_OTEL: WorkflowTemplate = {
  slug: "unified-delegation-otel",
  name: UNIFIED_DELEGATION_GRAPH_NAME,
  description:
    "The unified LangGraph StateGraph: PH01–PH05 delivery graph with breakered TDD coding/QA loops, defect routing and HITL gates that write the ApprovalLedger; PH06–PH08 ops run as a separate workflow. Every LLM call passes the Model Gateway (PII redaction, token accounting, cost); the single OTel provider dual-writes GenAI semconv into the SQLite span store (OTLP ingest on POST /api/otel/v1/traces), rendered by the AgentPrism-compatible TraceViewer. Advisory nodes never execute code or approve gates by themselves.",
  category: "delegation",
  graph: {
    nodes: [
      node("u-intake", "PH01 Intake + PH02 Charter (S1)", "agent", 80, 80, "Intake/charter work, then Gate 1 interrupt() -> ApprovalLedger."),
      node("u-gate1", "Gate 1 HITL: Feasibility", "human", 80, 210, "interrupt() -> ApprovalLedger; REVISE loops, HOLD -> HoldRisk."),
      node("u-ph03", "PH03 Design + TDD Contract (S2)", "agent", 80, 340, "SDD/ADR/WBS/RTM + acceptance/test-ids/repro; SHA-256 locked at the PH03 gate."),
      node("u-gate2", "Gate 2 HITL: Design & Test Contract", "human", 80, 470, "Seal locks test_suite_sha256; contract defects route back here."),
      node("u-ph04", "PH04 TDD Coding Loop (S4)", "agent", 80, 600, "Red baseline -> coder (advisory) -> tamper guard -> breaker 1-2 coder / 3 supervisor / 4+ hold. Shell stays behind its own gate."),
      node("u-ph05", "PH05 Independent QA (S3)", "agent", 80, 730, "RTM + hash-match policy; triage code|design|contract before the breaker."),
      node("u-gate3", "Gate 3 HITL: Release / Cutover", "human", 80, 860, "Approval seals and starts the separate ops workflow."),
      node("u-ops", "PH06/PH07 Ops Workflow (S5, separate thread)", "agent", 80, 990, "Telemetry aggregates only; event classifier, tuning breaker, emergency gate, CR budget guard."),
      node("u-ph08", "PH08 Closure", "end", 80, 1120, "RTM + archive summary; closed operational & governed."),
      node("u-gw", "Model Gateway (D4)", "data", 560, 340, "Single callProvider boundary: PII redaction + surrogate vault, token accounting, cost attribution, SHA-256 prompt/response hashes. No content in spans (D8)."),
      node("u-otel", "Single OTel Provider -> GenAi + Cost -> SQLite Spans (D1-D5)", "data", 560, 600, "One NodeTracerProvider; dual-write OpenInference->GenAI; append-only otel_spans; POST /api/otel/v1/traces ingest."),
      node("u-view", "TraceViewer + Cost Dashboards (D6/D7)", "data", 560, 860, "AgentPrism-compatible adapter renders the same OTLP JSON; cost-by-phase/model SQL-equivalent aggregates; EvalFeed proposals are human-approved only."),
      node("u-rag", "Context Broker + Seal Ingest (T0a/T0b/T1-T4)", "data", 560, 1120, "RBAC pre-filter, lineage|semantic|both classification; checkpointer (T0a) split from governance counters/seals (T0b)."),
    ],
    edges: [
      edge("u-intake", "u-gate1"),
      edge("u-gate1", "u-ph03", "APPROVE"),
      edge("u-gate1", "u-intake", "REVISE", false, LEFT_LOOP),
      edge("u-ph03", "u-gate2"),
      edge("u-gate2", "u-ph04", "APPROVE + Seal"),
      edge("u-gate2", "u-ph03", "REVISE", false, LEFT_LOOP),
      edge("u-ph04", "u-ph05"),
      edge("u-ph05", "u-gate3"),
      edge("u-gate3", "u-ops", "APPROVE (separate workflow)"),
      edge("u-ops", "u-ph08"),
      edge("u-ph04", "u-gw", "LLM call", true),
      edge("u-ph05", "u-gw", "LLM call", true),
      edge("u-gw", "u-otel", "gen_ai spans + cost", true),
      edge("u-otel", "u-view", "OTLP JSON", true),
      edge("u-ph03", "u-rag", "evidence", true),
      edge("u-rag", "u-ph04", "scoped context", true, { sourceHandle: "source-left", targetHandle: "target-right" }),
    ],
  },
};
