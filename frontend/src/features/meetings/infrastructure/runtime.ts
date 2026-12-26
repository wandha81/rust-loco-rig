import "server-only";
import { callProvider, type ProviderModel } from "@/ai/model/gateway";
import { resolveKey } from "@/platform/ai/request-shaping";
import type { DiscussionKind } from "@/shared/rank";
import type { Workspace } from "@/features/workspace";
import type { AgentRosterDTO } from "@/features/agents";
import type { ParticipantInput, SupervisorInput } from "./deepagent/meeting-graph";
import type { SupervisorDecision } from "@/shared/meeting";
import { buildParticipantSystemPrompt, buildParticipantTurnPrompt, buildSupervisorSystemPrompt, buildSupervisorTurnPrompt, parseSupervisorDecision } from "@/features/meetings/domain/runtime";
import type { MeetingWorkflowTracing } from "./deepagent/workflow-trace";
import { createMeetingSubAgentRuntime } from "./deepagent/meeting-subagents";

/**
 * The model-backed runners for the meeting supervisor graph.
 *
 * This is the execution adapter: the graph owns identity, caps and transcript assembly, and
 * this module only turns one supervisor step or one participant turn into a bounded provider
 * call through the existing `callProvider` path (so every call lands in `ai_calls`). The
 * DeepAgents coordinator/subagent middleware can replace these internals behind the same
 * interface without touching the graph.
 */

export interface MeetingRuntimeInput {
  workspace: Pick<Workspace, "models">;
  caller: AgentRosterDTO;
  participants: readonly AgentRosterDTO[];
  agenda: string;
  placeName: string;
  kind: DiscussionKind;
  defaultUserAgent?: string;
  /**
   * `deepagents` runs each participant turn as an isolated DeepAgents subagent
   * (`createAgent` over `RimoraProviderChatModel`, no tools) instead of a direct provider call.
   */
  participantRuntime?: "callProvider" | "deepagents";
  /** Re-checks the participant immediately before a DeepAgents turn. */
  authorizeCall?: (agentId: number) => Promise<boolean>;
  tracing?: MeetingWorkflowTracing;
}

export interface MeetingRuntime {
  supervisor: (input: SupervisorInput) => Promise<SupervisorDecision>;
  participant: (input: ParticipantInput) => Promise<{ text: string } | null>;
}

function modelFor(workspace: Pick<Workspace, "models">, agent: AgentRosterDTO): ProviderModel | null {
  const model = workspace.models.find((entry) => entry.id === agent.modelId);
  if (!model || !resolveKey(model)) return null;
  return {
    provider: model.provider,
    modelId: model.modelId,
    ...(model.baseUrl ? { baseUrl: model.baseUrl } : {}),
    apiType: model.apiType,
    keySlotIndex: model.keySlotIndex,
    headers: model.headers,
    ...(model.userAgent ? { userAgent: model.userAgent } : {}),
  };
}

export function buildMeetingRunners(input: MeetingRuntimeInput): MeetingRuntime {
  const { workspace, caller, participants, agenda, placeName, kind } = input;
  const byId = new Map(participants.map((participant) => [participant.id, participant]));
  let sequence = 0;

  // DeepAgents participant runtime: one isolated subagent per turn, built only from
  // participants that actually have a usable model.
  const subagentRuntime = input.participantRuntime === "deepagents"
    ? createMeetingSubAgentRuntime({
        participants: participants.flatMap((participant) => {
          const model = modelFor(workspace, participant);
          if (!model) return [];
          return [{
            agentId: participant.id,
            name: participant.name,
            model,
            systemPrompt: buildParticipantSystemPrompt({
              agentName: participant.name,
              agentTitle: participant.title,
              rank: participant.rank,
              callerName: caller.name,
              kind,
              placeName,
            }),
          }];
        }),
        defaultUserAgent: input.defaultUserAgent,
        authorizeCall: input.authorizeCall,
        tracing: input.tracing,
      })
    : null;

  const supervisor = async (state: SupervisorInput): Promise<SupervisorDecision> => {
    const model = modelFor(workspace, caller);
    if (!model) return { type: "finalize" };
    const system = buildSupervisorSystemPrompt({
      callerName: caller.name,
      callerTitle: caller.title,
      participants: state.participants,
    });
    const user = buildSupervisorTurnPrompt({
      agenda,
      placeName,
      transcript: state.transcript,
      perAgent: state.perAgent,
      remainingTurns: state.remainingTurns,
      ...(state.deepDive ? { deepDive: state.deepDive } : {}),
    });
    try {
      const reply = await callProvider(
        model,
        model.modelId,
        system,
        [{ role: "user", content: user }],
        `rimora-meeting-supervisor-${caller.id}-${++sequence}`,
        {
          defaultUserAgent: input.defaultUserAgent,
          workflow: "meeting",
          actorId: caller.id,
          actorName: caller.name,
          promptComponents: {
            systemChars: system.length,
            userTurnChars: user.length,
            totalChars: system.length + user.length,
          },
        },
      );
      return parseSupervisorDecision(reply, state.participants.map((participant) => participant.agentId))
        ?? { type: "finalize" };
    } catch {
      // A meeting always ends with a transcript; a provider failure just ends the loop.
      return { type: "finalize" };
    }
  };

  const participant = async (state: ParticipantInput): Promise<{ text: string } | null> => {
    const agent = byId.get(state.agentId);
    if (!agent) return null;
    const user = buildParticipantTurnPrompt({
      agenda,
      transcript: state.transcript,
      question: state.question,
    });
    if (subagentRuntime) {
      const text = await subagentRuntime.run(state.agentId, user);
      return text ? { text } : null;
    }
    const model = modelFor(workspace, agent);
    if (!model) return null;
    const system = buildParticipantSystemPrompt({
      agentName: agent.name,
      agentTitle: agent.title,
      rank: agent.rank,
      callerName: caller.name,
      kind,
      placeName,
    });
    try {
      const reply = await callProvider(
        model,
        model.modelId,
        system,
        [{ role: "user", content: user }],
        `rimora-meeting-${caller.id}-${agent.id}-${++sequence}`,
        {
          defaultUserAgent: input.defaultUserAgent,
          workflow: "meeting",
          actorId: agent.id,
          actorName: agent.name,
          promptComponents: {
            systemChars: system.length,
            userTurnChars: user.length,
            totalChars: system.length + user.length,
          },
        },
      );
      const text = reply.trim();
      return text ? { text } : null;
    } catch {
      return null;
    }
  };

  return { supervisor, participant };
}
