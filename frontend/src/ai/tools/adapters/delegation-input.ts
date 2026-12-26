import { z } from "zod";
import { MAX_FANOUT_CHILDREN } from "@/features/delegation/server/dispatch-actions";
import { argumentObject, InvalidToolArgumentError, type JsonSchema } from "@/ai/tools/contracts";

export const DELEGATE_PLAN_MAX_BRIEF_CHARS = 1_000;
const DELEGATE_PLAN_MAX_CHILDREN = MAX_FANOUT_CHILDREN;

interface DelegatePlanChild {
  agentId: number;
  brief: string;
}

export interface DelegatePlanInput {
  projectId: number;
  children: DelegatePlanChild[];
  /** `meeting` keeps the existing workflow vocabulary; no new label is introduced. */
  workflow: "meeting" | "sdlc_report";
}

const DEFAULT_WORKFLOW: DelegatePlanInput["workflow"] = "sdlc_report";

function parsePositiveId(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new InvalidToolArgumentError(`${label} must be a positive whole number`);
  }
  return value;
}

function parseBrief(value: unknown): string {
  if (typeof value !== "string") throw new InvalidToolArgumentError("brief must be text");
  const brief = value.trim();
  if (!brief) throw new InvalidToolArgumentError("brief must contain at least one character");
  if (brief.length > DELEGATE_PLAN_MAX_BRIEF_CHARS) {
    throw new InvalidToolArgumentError(`brief must contain at most ${DELEGATE_PLAN_MAX_BRIEF_CHARS} characters`);
  }
  if (brief.includes("\0")) throw new InvalidToolArgumentError("brief must not contain null bytes");
  return brief;
}

function parseChildren(value: unknown): DelegatePlanChild[] {
  if (!Array.isArray(value)) throw new InvalidToolArgumentError("children must be a list");
  if (value.length === 0) throw new InvalidToolArgumentError("children must contain at least one item");
  // Refuse an oversized plan *here* as well: the dispatcher's typed `too_many_children`
  // remaining the authority, this only avoids building a payload it would reject anyway.
  if (value.length > DELEGATE_PLAN_MAX_CHILDREN) {
    throw new InvalidToolArgumentError(`children must contain at most ${DELEGATE_PLAN_MAX_CHILDREN} items`);
  }
  const seen = new Set<number>();
  return value.map((item, index) => {
    const child = argumentObject(item, ["agentId", "brief"]);
    const agentId = parsePositiveId(child.agentId, `children[${index}].agentId`);
    if (seen.has(agentId)) throw new InvalidToolArgumentError("each child may appear only once");
    seen.add(agentId);
    return { agentId, brief: parseBrief(child.brief) };
  });
}

export const delegatePlanInput = z.preprocess((value) => {
  const input = argumentObject(value, ["projectId", "children", "workflow"]);
  const workflow = input.workflow === undefined ? DEFAULT_WORKFLOW : input.workflow;
  if (workflow !== "meeting" && workflow !== "sdlc_report") {
    throw new InvalidToolArgumentError("workflow must be meeting or sdlc_report");
  }
  return {
    projectId: parsePositiveId(input.projectId, "projectId"),
    children: parseChildren(input.children),
    workflow,
  };
}, z.strictObject({
  projectId: z.number().int().min(1),
  workflow: z.enum(["meeting", "sdlc_report"]).optional(),
  children: z.array(z.strictObject({
    agentId: z.number().int().min(1),
    brief: z.string().min(1).max(DELEGATE_PLAN_MAX_BRIEF_CHARS),
  })),
}).transform((input) => ({
  projectId: input.projectId,
  children: input.children,
  workflow: input.workflow as DelegatePlanInput["workflow"],
})));

// The public schema historically omitted Zod's safe-integer upper bounds.
export function projectDelegationWireSchema(schema: JsonSchema): JsonSchema {
  delete schema.properties!.projectId.maximum;
  delete schema.properties!.children.items!.properties!.agentId.maximum;
  return schema;
}
