import { z } from "zod";
import { CONTEXT_TITLE_MAX, CONTEXT_BODY_MAX, NOTES_MAX, validateContext } from "@/features/knowledge";
import { RANKS, isRank, type Rank } from "@/shared/rank";;
import { argumentObject, InvalidToolArgumentError, type JsonSchema } from "@/ai/tools/contracts";
import { parsePositiveInt, parseText } from "./input-utils";
import type { ContextCreateInput, ContextUpdateInput, SharedContextUpdateInput } from "@/features/knowledge";
export type { ContextCreateInput, ContextUpdateInput, SharedContextUpdateInput } from "@/features/knowledge";

function parseContextsCreate(value: unknown) {
  const input = argumentObject(value, ["title", "body", "audience"]);
  const title = parseText(input.title, "title", 1, CONTEXT_TITLE_MAX);
  const body = parseText(input.body, "body", 1, CONTEXT_BODY_MAX);
  const audience = typeof input.audience === "string" ? input.audience.trim() : "";
  const fields = validateContext({ title, body, audience });
  if (Object.keys(fields).length) throw new InvalidToolArgumentError(Object.values(fields).join(" "));
  return { title, body, audience: audience as Rank };
}

function parseContextsUpdate(value: unknown) {
  const input = argumentObject(value, ["id", "title", "body", "audience"]);
  const out: ContextUpdateInput = { id: parsePositiveInt(input.id, "id") };
  if (Object.hasOwn(input, "title")) out.title = parseText(input.title, "title", 1, CONTEXT_TITLE_MAX);
  if (Object.hasOwn(input, "body")) out.body = parseText(input.body, "body", 1, CONTEXT_BODY_MAX);
  if (Object.hasOwn(input, "audience")) {
    if (!isRank(input.audience)) throw new InvalidToolArgumentError("audience must be a valid rank");
    out.audience = input.audience;
  }
  if (out.title === undefined && out.body === undefined && out.audience === undefined) {
    throw new InvalidToolArgumentError("Provide at least one field to update (title, body, or audience)");
  }
  return out;
}

function parseSharedContextUpdate(value: unknown) {
  const input = argumentObject(value, ["notes", "includeProjects", "includeActivity", "includeMeetings"]);
  const out: SharedContextUpdateInput = {};
  if (Object.hasOwn(input, "notes")) {
    if (typeof input.notes !== "string" || input.notes.length > NOTES_MAX) {
      throw new InvalidToolArgumentError(`notes must be text up to ${NOTES_MAX} characters`);
    }
    out.notes = input.notes.replace(/\r\n/g, "\n");
  }
  for (const flag of ["includeProjects", "includeActivity", "includeMeetings"] as const) {
    if (Object.hasOwn(input, flag)) {
      if (typeof input[flag] !== "boolean") throw new InvalidToolArgumentError(`${flag} must be a boolean`);
      out[flag] = input[flag];
    }
  }
  if (Object.keys(out).length === 0) throw new InvalidToolArgumentError("Provide at least one shared context field to update");
  return out;
}

const title = z.string().min(1).max(CONTEXT_TITLE_MAX);
const body = z.string().min(1).max(CONTEXT_BODY_MAX);
const audience = z.enum(RANKS);

export const rimoraContextsCreateInput = z.preprocess(parseContextsCreate, z.strictObject({ title, body, audience }));
export const rimoraContextsUpdateInput = z.preprocess(parseContextsUpdate, z.strictObject({
  id: z.number().int().min(1), title: title.optional(), body: body.optional(), audience: audience.optional(),
}));
export const rimoraSharedContextUpdateInput = z.preprocess(parseSharedContextUpdate, z.strictObject({
  notes: z.string().max(NOTES_MAX).optional(),
  includeProjects: z.boolean().optional(), includeActivity: z.boolean().optional(), includeMeetings: z.boolean().optional(),
}));

export function projectRimoraContextRequiredWire(schema: JsonSchema): JsonSchema {
  return { type: schema.type, additionalProperties: schema.additionalProperties, required: schema.required, properties: schema.properties };
}
export function projectRimoraContextUpdateWire(schema: JsonSchema): JsonSchema {
  delete schema.properties!.id.maximum;
  return projectRimoraContextRequiredWire(schema);
}
export function projectRimoraSharedContextWire(schema: JsonSchema): JsonSchema {
  return { type: schema.type, additionalProperties: schema.additionalProperties, properties: schema.properties };
}
