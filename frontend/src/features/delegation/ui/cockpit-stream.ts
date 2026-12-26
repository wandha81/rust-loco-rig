import { Activity, AlertTriangle, Check, Clock, FileText, ScrollText, ShieldAlert, Wrench, X } from "lucide-react";
import type { Tone } from "@/components/ui";
import type { DelegationCockpitDTO } from "../application/cockpit-dto";

/**
 * Execution-stream derivation for the delegation cockpit: the
 * typed event list built from run steps, checkpoints, and traces.
 * Extracted verbatim from DelegationCockpit (slice 4ag).
 */
export interface StreamEvent {
  id: string;
  kind: "queued" | "todo" | "reasoning" | "tool" | "model" | "artifact" | "document" | "interrupt" | "decision" | "error";
  at?: string;
  title: string;
  body?: string;
  meta?: string;
  tone: Tone;
  payload: Record<string, unknown>;
}

export function buildStream(cockpit: DelegationCockpitDTO): StreamEvent[] {
  const { run } = cockpit;
  const events: StreamEvent[] = [];
  if (!run) return events;

  events.push({
    id: "queued",
    kind: "queued",
    at: run.createdAt,
    title: "Delegation run queued",
    body: `Durable LangGraph worker picked up workflow “${run.workflowName || "—"}”.`,
    tone: "neutral",
    payload: { runId: run.runId, threadId: run.threadId, workflowName: run.workflowName, createdAt: run.createdAt },
  });

  run.steps.forEach((step, index) => {
    events.push({
      id: `todo-${step.key}-${index}`,
      kind: "todo",
      title: step.label,
      body: step.detail || undefined,
      meta: `${step.phase ? step.phase.charAt(0).toUpperCase() + step.phase.slice(1) : "Workflow"} · ${step.agentName || "unassigned"}${step.skills.length ? ` · skills: ${step.skills.join(", ")}` : ""}`,
      tone: "lake",
      payload: { ...step, index: index + 1 },
    });
  });

  run.transcript.forEach((line, index) => {
    events.push({
      id: `reason-${index}`,
      kind: "reasoning",
      title: `${line.name} · ${line.role}`,
      body: line.text,
      tone: "plum",
      payload: { ...line, index },
    });
  });

  const timed: StreamEvent[] = [];
  cockpit.tools.forEach((tool) => {
    timed.push({
      id: `tool-${tool.requestId}`,
      kind: "tool",
      at: tool.createdAt,
      title: tool.toolName,
      body: `${tool.principalName} · ${tool.status}${tool.errorCategory ? ` (${tool.errorCategory})` : ""}`,
      meta: "controlled tool harness",
      tone: tool.errorCategory ? "clay" : "neutral",
      payload: { ...tool },
    });
  });
  cockpit.traces.forEach((span) => {
    timed.push({
      id: `model-${span.callId}`,
      kind: "model",
      at: span.createdAt,
      title: `${span.actorName || "system"} → ${span.provider} · ${span.modelId}`,
      body: `${span.status} · ${span.latencyMs} ms${span.totalTokens !== null ? ` · ${span.totalTokens} tokens` : ""}`,
      meta: `provider call · ${span.workflow}`,
      tone: span.status === "success" ? "mint" : "clay",
      payload: { ...span },
    });
  });
  cockpit.artifacts
    .filter((artifact) => artifact.fromThisRun)
    .forEach((artifact) => {
      timed.push({
        id: `artifact-${artifact.id}`,
        kind: "artifact",
        at: artifact.createdAt,
        title: artifact.path,
        body: `${artifact.phase} · v${artifact.version} · ${artifact.status}`,
        meta: "virtual filesystem write",
        tone: "sun",
        payload: { ...artifact, content: undefined },
      });
    });
  timed.sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
  events.push(...timed);

  if (run.summary || run.body) {
    events.push({
      id: "document",
      kind: "document",
      title: "Initial kickoff document drafted",
      body: run.summary || undefined,
      meta: run.documentSource === "model" ? run.sourceLabel || "model-generated" : run.sourceLabel || "local fallback",
      tone: "mint",
      payload: { summary: run.summary, source: run.documentSource, sourceLabel: run.sourceLabel, body: run.body },
    });
  }

  if (run.status === "awaiting_approval") {
    events.push({
      id: "interrupt",
      kind: "interrupt",
      title: "LangGraph interrupt()",
      body: "Paused at the human approval gate awaiting the reviewer's decision on the kickoff document.",
      meta: `approval window expires ${run.approvalExpiresAt ? new Date(run.approvalExpiresAt).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "—"}`,
      tone: "sun",
      payload: {
        interruptType: "PROJECT_KICKOFF_APPROVAL",
        runId: run.runId,
        workflowName: run.workflowName,
        documentSource: run.documentSource,
        stepsPlanned: run.steps.length,
        approvalExpiresAt: run.approvalExpiresAt,
      },
    });
  }

  if (run.decisionNote || run.completedAt || run.errorDetail) {
    events.push({
      id: "decision",
      kind: run.errorDetail ? "error" : "decision",
      at: run.completedAt ?? undefined,
      title: run.errorDetail
        ? "Run failed"
        : run.status === "approved"
          ? "Approved — kickoff committed"
          : run.status === "rejected"
            ? "Rejected — remediation requested"
            : run.status === "expired"
              ? "Approval window expired"
              : "Run closed",
      body: run.errorDetail || run.decisionNote || undefined,
      tone: run.errorDetail || run.status === "rejected" ? "clay" : run.status === "approved" ? "mint" : "neutral",
      payload: { status: run.status, decisionNote: run.decisionNote, errorDetail: run.errorDetail, completedAt: run.completedAt },
    });
  }

  return events;
}

export const EVENT_ICON: Record<StreamEvent["kind"], typeof Activity> = {
  queued: Clock,
  todo: Check,
  reasoning: ScrollText,
  tool: Wrench,
  model: Activity,
  artifact: FileText,
  document: FileText,
  interrupt: AlertTriangle,
  decision: Check,
  error: X,
};
