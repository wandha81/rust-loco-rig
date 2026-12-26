import type { StoredSpanLike } from "@/features/telemetry";
import type { WorkflowGraph } from "@/features/workflows";
import type {
  DelegationArtifactDTO,
  DelegationCheckpointDTO,
  DelegationToolCallDTO,
  DelegationTraceSpanDTO,
  ProjectDelegationBriefDTO,
} from "../domain/delegation-dto";

/** Everything the LangGraph execution cockpit renders on the project detail page. */
export interface DelegationCockpitDTO {
  run: ProjectDelegationBriefDTO | null;
  /** The configured delegation workflow (creation-time choice, resolved). */
  workflow: {
    id: number;
    name: string;
    slug: string | null;
    category: string;
    description: string;
    isTemplate: boolean;
    /** delegation_run | project | default — where the configuration came from. */
    source: "delegation_run" | "project" | "default" | "missing";
  } | null;
  /** Workflow graph for the topology panel (same document the /workflow editor renders). */
  graph: WorkflowGraph;
  checkpoints: DelegationCheckpointDTO[];
  tools: DelegationToolCallDTO[];
  artifacts: DelegationArtifactDTO[];
  traces: DelegationTraceSpanDTO[]; otelSpans: StoredSpanLike[];
  otelCostByPhase: Array<{ phase: string; spans: number; costMinor: number; costUsd: number }>;
  /** The live graph-state snapshot rendered as JSON in the inspector. */
  state: Record<string, unknown>;
}
