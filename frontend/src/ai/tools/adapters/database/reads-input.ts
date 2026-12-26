import { z } from "zod";
import { argumentObject, InvalidToolArgumentError, type JsonSchema } from "@/ai/tools/contracts";
import { TASK_STATUSES, type TaskStatus } from "@/shared/model";
import type { ProjectsListInput, ProjectGetInput, TasksListInput } from "@/features/projects";
export type { ProjectsListInput, ProjectGetInput, TasksListInput } from "@/features/projects";

const PAGINATION_MAX = 50;
const VALID_PROJECT_FILTERS = ["active", "archived", "all"] as const;

export function parseId(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new InvalidToolArgumentError(`${label} must be a positive whole number`);
  }
  return value;
}

function parsePagination(input: Record<string, unknown>): Pick<ProjectsListInput, "limit" | "offset"> {
  const rawLimit = input.limit === undefined ? 25 : input.limit;
  const rawOffset = input.offset === undefined ? 0 : input.offset;
  if (typeof rawLimit !== "number" || !Number.isSafeInteger(rawLimit) || rawLimit < 1) {
    throw new InvalidToolArgumentError("limit must be a positive whole number");
  }
  if (typeof rawOffset !== "number" || !Number.isSafeInteger(rawOffset) || rawOffset < 0 || rawOffset > 1_000_000) {
    throw new InvalidToolArgumentError("offset must be a whole number from 0 to 1000000");
  }
  return { limit: Math.min(rawLimit, PAGINATION_MAX), offset: rawOffset };
}

export function parseTaskStatus(value: unknown): TaskStatus {
  if (typeof value !== "string" || !TASK_STATUSES.includes(value as TaskStatus)) {
    throw new InvalidToolArgumentError("status is not a supported task status");
  }
  return value as TaskStatus;
}

const pagination = {
  limit: z.number().int().min(1).max(PAGINATION_MAX).optional(),
  offset: z.number().int().min(0).optional(),
};

// Zod advertises safe integer maxima that the historical wire schema did not.
export function projectDatabaseReadWire(schema: JsonSchema): JsonSchema {
  for (const name of ["id", "projectId", "offset"]) {
    const field = schema.properties?.[name];
    if (field) delete field.maximum;
  }
  return schema;
}

export const dbProjectsListInput = z.preprocess((value) => {
  const input = argumentObject(value, ["status", "limit", "offset"]);
  const status = input.status === undefined ? "active" : input.status;
  if (typeof status !== "string" || !(VALID_PROJECT_FILTERS as readonly string[]).includes(status)) {
    throw new InvalidToolArgumentError("status must be active, archived, or all");
  }
  return { status: status as ProjectsListInput["status"], ...parsePagination(input) };
}, z.strictObject({ status: z.enum(VALID_PROJECT_FILTERS).optional(), ...pagination }).transform((input) => input as ProjectsListInput));

export const dbProjectsGetInput = z.preprocess(
  (value) => argumentObject(value, ["id"]),
  z.strictObject({ id: z.preprocess((value) => parseId(value, "id"), z.number().int().min(1)) }),
);

export const dbTasksListInput = z.preprocess((value) => {
  const input = argumentObject(value, ["projectId", "status", "limit", "offset"]);
  return {
    projectId: parseId(input.projectId, "projectId"),
    ...(input.status === undefined ? {} : { status: parseTaskStatus(input.status) }),
    ...parsePagination(input),
  };
}, z.strictObject({
  projectId: z.number().int().min(1),
  status: z.enum(TASK_STATUSES).optional(),
  ...pagination,
}).transform((input) => input as TasksListInput));
