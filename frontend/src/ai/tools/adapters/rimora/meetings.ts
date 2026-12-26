import "server-only";
import { defineTool } from "@/ai/tools/define-tool";
import { withAuthorization } from "./authorization";
import { eraseRegisteredTool, type RegisteredTool, type RegisteredToolEntry, type ToolExecutionContext } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import type { MeetingConveneInput } from "@/features/meetings";
import { DiscussionKind } from "@/shared/rank";;
import { projectRimoraKnowledgeListWire } from "./knowledge-list-input";
import { meetingsListInput, meetingsConveneInput, projectMeetingWire } from "./meetings-input";

/* ==========================================================================
 * G. Meetings
 * ========================================================================== */

/**
 * Meetings owns the meeting operations, bound by the orchestrator into the
 * execution context (WP3 slice 3k) — this adapter must not import feature
 * infrastructure. Fail closed when unbound.
 */
function meetingServices(context: ToolExecutionContext) {
  const services = context.services?.meetings;
  if (!services) {
    throw new ToolExecutionError("internal", "Meeting operations are unavailable in this execution context.");
  }
  return services;
}

const rimoraMeetingsList: RegisteredTool<{ limit: number; offset: number }, Array<{
  id: number;
  kind: string;
  place: string;
  topic: string;
  callerId: number;
  callerName: string;
  participantIds: number[];
  agenda: string;
  createdAt: string;
}>> = defineTool({
  name: "rimora.meetings.list",
  version: 1,
  description: "List recent RIMORA internal meetings.",
  capability: "rimora",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: meetingsListInput,
  projectWireSchema: projectRimoraKnowledgeListWire,
  async execute(args, context) {
    return await meetingServices(context).list(args);
  },
});

const rimoraMeetingsConvene: RegisteredTool<MeetingConveneInput, {
  id: number;
  kind: DiscussionKind;
  topic: string;
  place: string;
  participantIds: number[];
}> = defineTool({
  name: "rimora.meetings.convene",
  version: 1,
  description: "Convene a RIMORA meeting (discussion, summon, or smallTalk) obeying company hierarchy rules.",
  capability: "rimora",
  risk: "write",
  approval: "required",
  timeoutMs: 8_000,
  maxResultBytes: 50_000,
  input: meetingsConveneInput,
  projectWireSchema: projectMeetingWire,
  async execute(args, context) {
    return await meetingServices(context).convene(args, context.principal);
  },
});

export const RIMORA_MEETING_TOOLS: readonly RegisteredToolEntry[] = [
  eraseRegisteredTool(withAuthorization(rimoraMeetingsList)),
  eraseRegisteredTool(withAuthorization(rimoraMeetingsConvene)),
];
