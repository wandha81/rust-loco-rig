import { z } from "zod";
import { PROJECT_KINDS, isPriorityLevel, isProjectKind } from "@/features/projects";
import { MANAGEMENT_STYLES, isManagementStyle } from "@/shared/management-style";;
import { argumentObject, InvalidToolArgumentError, type JsonSchema } from "@/ai/tools/contracts";
import { parsePositiveInt, parseOptionalInt, parseText, parseDate } from "./input-utils";

import type { RimoraProjectUpdateInput, RimoraProjectArchiveInput, RimoraProjectMemberInput } from "@/features/projects";
export type { RimoraProjectUpdateInput, RimoraProjectArchiveInput, RimoraProjectMemberInput } from "@/features/projects";

function parseRimoraProjectUpdate(value: unknown): RimoraProjectUpdateInput {
  const input = argumentObject(value, ["id", "patch"]);
  const id = parsePositiveInt(input.id, "id");
  const rawPatch = argumentObject(input.patch, [
    "name", "summary", "priorityLevel", "kind", "startDate", "dueDate", "standupMin", "leadId", "managementStyle",
  ]);
  const patch: RimoraProjectUpdateInput["patch"] = {};
  if (Object.hasOwn(rawPatch, "name")) patch.name = parseText(rawPatch.name, "name", 2, 80);
  if (Object.hasOwn(rawPatch, "summary")) patch.summary = parseText(rawPatch.summary, "summary", 10, 400);
  if (Object.hasOwn(rawPatch, "priorityLevel")) {
    const lvl = parsePositiveInt(rawPatch.priorityLevel, "priorityLevel");
    if (!isPriorityLevel(lvl)) throw new InvalidToolArgumentError("priorityLevel must be 1–5");
    patch.priorityLevel = lvl;
  }
  if (Object.hasOwn(rawPatch, "kind")) {
    if (!isProjectKind(rawPatch.kind)) throw new InvalidToolArgumentError("kind must be feature or bugfix");
    patch.kind = rawPatch.kind;
  }
  if (Object.hasOwn(rawPatch, "startDate")) patch.startDate = parseDate(rawPatch.startDate, "startDate");
  if (Object.hasOwn(rawPatch, "dueDate")) patch.dueDate = parseDate(rawPatch.dueDate, "dueDate");
  if (Object.hasOwn(rawPatch, "standupMin")) patch.standupMin = parseOptionalInt(rawPatch.standupMin, "standupMin", 0, 1439);
  if (Object.hasOwn(rawPatch, "leadId")) {
    patch.leadId = rawPatch.leadId === null ? null : parsePositiveInt(rawPatch.leadId, "leadId");
  }
  if (Object.hasOwn(rawPatch, "managementStyle")) {
    if (!isManagementStyle(rawPatch.managementStyle)) throw new InvalidToolArgumentError("managementStyle is not supported");
    patch.managementStyle = rawPatch.managementStyle;
  }
  if (Object.keys(patch).length === 0) throw new InvalidToolArgumentError("patch must contain at least one field");
  return { id, patch };
}

function parseRimoraProjectArchive(value: unknown): RimoraProjectArchiveInput {
  const input = argumentObject(value, ["id", "restore"]);
  if (input.restore !== undefined && typeof input.restore !== "boolean") {
    throw new InvalidToolArgumentError("restore must be a boolean");
  }
  return { id: parsePositiveInt(input.id, "id"), restore: input.restore === true };
}

function parseRimoraProjectMember(value: unknown): RimoraProjectMemberInput {
  const input = argumentObject(value, ["projectId", "agentId"]);
  return { projectId: parsePositiveInt(input.projectId, "projectId"), agentId: parsePositiveInt(input.agentId, "agentId") };
}

const patch = z.strictObject({
  name: z.string().min(2).max(80).optional(),
  summary: z.string().min(10).max(400).optional(),
  priorityLevel: z.number().int().min(1).max(5).optional(),
  kind: z.enum(PROJECT_KINDS).optional(),
  startDate: z.string().optional(),
  dueDate: z.string().optional(),
  standupMin: z.number().int().min(0).max(1439).optional(),
  leadId: z.number().int().min(1).nullable().optional(),
  managementStyle: z.enum(MANAGEMENT_STYLES).optional(),
});

export const rimoraProjectUpdateInput = z.preprocess(parseRimoraProjectUpdate, z.strictObject({
  id: z.number().int().min(1), patch,
}));
export const rimoraProjectArchiveInput = z.preprocess(parseRimoraProjectArchive, z.strictObject({
  id: z.number().int().min(1),
  restore: z.boolean().describe("True to restore an archived project; false/omitted to archive.").optional(),
}).transform((input) => input as RimoraProjectArchiveInput));
export const rimoraProjectMemberInput = z.preprocess(parseRimoraProjectMember, z.strictObject({
  projectId: z.number().int().min(1), agentId: z.number().int().min(1),
}));

/** Preserve historical property order and omit Zod's unadvertised safe-integer bounds. */
function projectOuter(schema: JsonSchema): JsonSchema {
  return { type: schema.type, additionalProperties: schema.additionalProperties, required: schema.required, properties: schema.properties };
}

export function projectRimoraProjectUpdateWire(schema: JsonSchema): JsonSchema {
  delete schema.properties!.id.maximum;
  const patch = schema.properties!.patch;
  const lead = patch.properties!.leadId as JsonSchema & { anyOf: JsonSchema[] };
  const id = lead.anyOf[0];
  id.type = ["integer", "null"];
  delete id.maximum;
  patch.properties!.leadId = id;
  schema.properties!.patch = { type: patch.type, additionalProperties: patch.additionalProperties, properties: patch.properties };
  return projectOuter(schema);
}
export function projectRimoraProjectArchiveWire(schema: JsonSchema): JsonSchema {
  delete schema.properties!.id.maximum;
  return projectOuter(schema);
}
export function projectRimoraProjectMemberWire(schema: JsonSchema): JsonSchema {
  delete schema.properties!.projectId.maximum;
  delete schema.properties!.agentId.maximum;
  return projectOuter(schema);
}
