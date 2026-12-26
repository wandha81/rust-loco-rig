import "server-only";
import { eq } from "drizzle-orm";
import { Command, END, START, StateGraph } from "@langchain/langgraph";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { LibSQLCheckpointSaver } from "./deepagent/checkpoint-saver";
import { withRimoraContext, RIMORA_TENANT_ID } from "@/features/telemetry";
import { UnifiedState, type UnifiedDelegationState } from "./unified-state";
import { phaseWork, supervisorNode } from "./unified-work";
import { gateHitl, gateNormalize, gateTransition, holdRemediateHitl, holdRemediatePersist } from "./unified-gates";

/* ------------------------------------------- graph ----------------------------------------- */

function buildGraph(workflow: "delivery" | "ops") {
  const graph = new StateGraph(UnifiedState)
    .addNode("phase_work", phaseWork)
    .addNode("supervisor", supervisorNode)
    .addNode("gate_hitl", gateHitl)
    .addNode("gate_normalize", gateNormalize)
    .addNode("gate_transition", gateTransition)
    .addNode("hold_hitl", holdRemediateHitl)
    .addNode("hold_persist", holdRemediatePersist)
    .addEdge(START, "phase_work")
    .addEdge("phase_work", "supervisor")
    .addEdge("supervisor", "gate_hitl")
    .addEdge("gate_hitl", "gate_normalize")
    .addEdge("gate_normalize", "gate_transition")
    .addConditionalEdges("gate_transition", (state: UnifiedDelegationState) => {
      if (state.outcome === "next") {
        const opsPhase = state.phase === "PH06" || state.phase === "PH07" || state.phase === "PH08";
        // W2: delivery graph ends at the PH05->PH06 handoff; ops runs its own graph/thread.
        if (workflow === "delivery" && opsPhase) return "ops_handoff";
        return "next_phase";
      }
      if (state.outcome === "held") return "hold";
      return "end";
    }, { next_phase: "phase_work", hold: "hold_hitl", end: END, ops_handoff: END })
    .addEdge("hold_hitl", "hold_persist")
    .addConditionalEdges("hold_persist", (state: UnifiedDelegationState) => state.outcome === "next" ? "next_phase" : state.outcome === "held" ? "hold_again" : "end", {
      next_phase: "phase_work", hold_again: "hold_hitl", end: END,
    });
  return graph.compile({ checkpointer: new LibSQLCheckpointSaver() });
}

let deliveryGraph: ReturnType<typeof buildGraph> | null = null;
let opsGraph: ReturnType<typeof buildGraph> | null = null;

export function getUnifiedDeliveryGraph() {
  deliveryGraph ??= buildGraph("delivery");
  return deliveryGraph;
}
export function getUnifiedOpsGraph() {
  opsGraph ??= buildGraph("ops");
  return opsGraph;
}

/** Invoke/resume inside the rimora.* ALS context so GenAiSpanProcessor stamps every span. */
export async function invokeUnifiedGraph(input: {
  workflow: "delivery" | "ops";
  threadId: string;
  runId: string;
  projectId: number;
  initial?: Omit<Partial<UnifiedDelegationState>, "runId" | "projectId" | "threadId">;
  resume?: Record<string, unknown>;
}): Promise<unknown> {
  const graph = input.workflow === "ops" ? getUnifiedOpsGraph() : getUnifiedDeliveryGraph();
  return withRimoraContext({
    tenantId: RIMORA_TENANT_ID, workflowId: `unified-${input.workflow}`,
    delegationRunId: input.runId, threadId: input.threadId,
  }, async () => {
    if (input.resume) {
      return graph.invoke(new Command({ resume: input.resume }), { configurable: { thread_id: input.threadId } });
    }
    return graph.invoke(
      { runId: input.runId, projectId: input.projectId, threadId: input.threadId, workflow: input.workflow, ...(input.initial ?? {}) },
      { configurable: { thread_id: input.threadId } },
    );
  });
}

/** True when a checkpointed invocation already exists for this thread (resume vs start). */
export async function unifiedThreadStarted(threadId: string): Promise<boolean> {
  const [row] = await db.select({ checkpointId: s.deepagentCheckpoints.checkpointId })
    .from(s.deepagentCheckpoints).where(eq(s.deepagentCheckpoints.threadId, threadId)).limit(1);
  return Boolean(row);
}
