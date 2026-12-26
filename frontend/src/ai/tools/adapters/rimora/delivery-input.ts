import { z } from "zod";
import { argumentObject, InvalidToolArgumentError, type JsonSchema } from "@/ai/tools/contracts";
import { parsePositiveInt, parseText, parsePagination, PAGINATION_MAX } from "./input-utils";

import type { StatusRequestInput } from "@/features/projects";
export type { StatusRequestInput } from "@/features/projects";

function parseProjectId(value: unknown): { projectId: number } {
  const input = argumentObject(value, ["projectId"]);
  return { projectId: parsePositiveInt(input.projectId, "projectId") };
}

function parseStatusRequest(value: unknown): StatusRequestInput {
  const input = argumentObject(value, ["action", "projectId", "targetId", "note", "requestId", "outcome"]);
  if (input.action === "create") {
    const note = input.note === undefined ? "" : parseText(input.note, "note", 0, 500);
    return {
      action: "create",
      projectId: parsePositiveInt(input.projectId, "projectId"),
      targetId: parsePositiveInt(input.targetId, "targetId"),
      note,
    };
  }
  if (input.action === "resolve") {
    const outcome = input.outcome === undefined ? "done" : input.outcome;
    if (outcome !== "done" && outcome !== "cancelled") {
      throw new InvalidToolArgumentError("outcome must be done or cancelled");
    }
    return { action: "resolve", requestId: parsePositiveInt(input.requestId, "requestId"), outcome };
  }
  throw new InvalidToolArgumentError("action must be create or resolve");
}

function parseId(value: unknown): { id: number } {
  const input = argumentObject(value, ["id"]);
  return { id: parsePositiveInt(input.id, "id") };
}

function parseReportsList(value: unknown): { projectId: number; limit: number; offset: number } {
  const input = argumentObject(value, ["projectId", "limit", "offset"]);
  return { projectId: parsePositiveInt(input.projectId, "projectId"), ...parsePagination(input) };
}

export const rimoraProjectIdInput = z.preprocess(parseProjectId, z.strictObject({ projectId: z.number().int().min(1) }));
export const rimoraIdInput = z.preprocess(parseId, z.strictObject({ id: z.number().int().min(1) }));
export const rimoraStatusRequestInput = z.preprocess(parseStatusRequest, z.strictObject({
  action: z.enum(["create", "resolve"]),
  projectId: z.number().int().min(1).optional(),
  targetId: z.number().int().min(1).optional(),
  note: z.string().max(500).optional(),
  requestId: z.number().int().min(1).optional(),
  outcome: z.enum(["done", "cancelled"]).optional(),
}).transform((input) => input as StatusRequestInput));
export const rimoraReportsListInput = z.preprocess(parseReportsList, z.strictObject({
  projectId: z.number().int().min(1),
  limit: z.number().int().min(1).max(PAGINATION_MAX).optional(),
  offset: z.number().int().min(0).optional(),
}).transform((input) => input as { projectId: number; limit: number; offset: number }));

function projectOuter(schema: JsonSchema): JsonSchema {
  return { type: schema.type, additionalProperties: schema.additionalProperties, required: schema.required, properties: schema.properties };
}
/** Preserve the historical wire schemas without Zod's safe-integer maxima. */
export function projectRimoraIdWire(schema: JsonSchema): JsonSchema {
  for (const field of Object.values(schema.properties!)) delete field.maximum;
  return projectOuter(schema);
}
export function projectRimoraStatusWire(schema: JsonSchema): JsonSchema {
  for (const key of ["projectId", "targetId", "requestId"]) delete schema.properties![key].maximum;
  return projectOuter(schema);
}
export function projectRimoraReportsWire(schema: JsonSchema): JsonSchema {
  delete schema.properties!.projectId.maximum;
  delete schema.properties!.offset.maximum;
  return projectOuter(schema);
}
