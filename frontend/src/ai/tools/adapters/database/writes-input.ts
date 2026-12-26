import { z } from "zod";
import { argumentObject, InvalidToolArgumentError, type JsonSchema } from "@/ai/tools/contracts";
import { isPhaseStatus, isSdlcPhaseKey } from "@/shared/sdlc";
import { TASK_STATUSES } from "@/shared/model";
import type { TaskCreateInput, TaskUpdateInput, PhaseUpdateInput } from "@/features/projects";
export type { TaskCreateInput, TaskUpdateInput, PhaseUpdateInput } from "@/features/projects";
import { parseId, parseTaskStatus } from "./reads-input";

const TASK_TITLE_MAX = 120;

function parseTitle(value: unknown): string {
  if (typeof value !== "string") throw new InvalidToolArgumentError("title must be text");
  const title = value.trim();
  if (!title || title.length > TASK_TITLE_MAX) {
    throw new InvalidToolArgumentError(`title must contain 1–${TASK_TITLE_MAX} characters`);
  }
  return title;
}

function parsePoints(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 13) {
    throw new InvalidToolArgumentError("points must be a whole number from 1 to 13");
  }
  return value;
}

function parseAssignee(value: unknown): number | null {
  if (value === null) return null;
  return parseId(value, "assigneeId");
}

const id = z.number().int().min(1);
const title = z.string().min(1).max(TASK_TITLE_MAX);
const points = z.number().int().min(1).max(13);
const assignee = z.number().int().min(1).nullable();

// Preserve the old wire's nullable representation, unrestricted phase strings,
// safe-integer omission and intentionally empty patch object without changing parsing.
export function projectDatabaseWriteWire(schema: JsonSchema): JsonSchema {
  for (const name of ["id", "projectId"]) {
    const field = schema.properties?.[name];
    if (field) delete field.maximum;
  }
  const patch = schema.properties?.patch;
  if (patch) delete patch.properties;
  const field = schema.properties?.assigneeId as (JsonSchema & { anyOf?: JsonSchema[] }) | undefined;
  if (field?.anyOf) {
    const [integer, nullable] = field.anyOf;
    integer.type = [integer.type as "integer", nullable.type as "null"];
    delete integer.maximum;
    schema.properties!.assigneeId = integer;
  }
  return schema;
}

export const dbTasksCreateInput = z.preprocess((value) => {
  const input = argumentObject(value, ["projectId", "title", "points", "assigneeId"]);
  return {
    projectId: parseId(input.projectId, "projectId"),
    title: parseTitle(input.title),
    points: parsePoints(input.points),
    assigneeId: input.assigneeId === undefined ? null : parseAssignee(input.assigneeId),
  };
}, z.strictObject({ projectId: id, title, points, assigneeId: assignee.optional() }).transform((input) => input as TaskCreateInput));

export const dbTasksUpdateInput = z.preprocess((value) => {
  const input = argumentObject(value, ["id", "patch"]);
  const rawPatch = argumentObject(input.patch, ["title", "status", "points", "assigneeId"]);
  const patch: TaskUpdateInput["patch"] = {};
  if (Object.hasOwn(rawPatch, "title")) patch.title = parseTitle(rawPatch.title);
  if (Object.hasOwn(rawPatch, "status")) patch.status = parseTaskStatus(rawPatch.status);
  if (Object.hasOwn(rawPatch, "points")) patch.points = parsePoints(rawPatch.points);
  if (Object.hasOwn(rawPatch, "assigneeId")) patch.assigneeId = parseAssignee(rawPatch.assigneeId);
  if (Object.keys(patch).length === 0) throw new InvalidToolArgumentError("patch must contain at least one supported field");
  return { id: parseId(input.id, "id"), patch };
}, z.strictObject({
  id,
  patch: z.strictObject({ title: title.optional(), status: z.enum(TASK_STATUSES).optional(), points: points.optional(), assigneeId: assignee.optional() }),
}));

export const dbPhasesUpdateInput = z.preprocess((value) => {
  const input = argumentObject(value, ["projectId", "phase", "status"]);
  if (!isSdlcPhaseKey(input.phase)) throw new InvalidToolArgumentError("phase is not a supported SDLC phase");
  if (!isPhaseStatus(input.status)) throw new InvalidToolArgumentError("status is not a supported phase status");
  return { projectId: parseId(input.projectId, "projectId"), phase: input.phase, status: input.status };
}, z.strictObject({ projectId: id, phase: z.string(), status: z.string() }).transform((input) => input as PhaseUpdateInput));
