import { z } from "zod";
import { argumentObject, type JsonSchema } from "@/ai/tools/contracts";
import { parsePagination, PAGINATION_MAX } from "./input-utils";

function parseContextsList(value: unknown): { limit: number; offset: number } {
  const input = argumentObject(value, ["limit", "offset"]);
  return parsePagination(input);
}

function parseSkillsList(value: unknown): { limit: number; offset: number } {
  return parsePagination(argumentObject(value, ["limit", "offset"]));
}

const pagination = z.strictObject({
  limit: z.number().int().min(1).max(PAGINATION_MAX).optional(),
  offset: z.number().int().min(0).optional(),
}).transform((input) => input as { limit: number; offset: number });

export const rimoraContextsListInput = z.preprocess(parseContextsList, pagination);
export const rimoraSkillsListInput = z.preprocess(parseSkillsList, pagination);

/** Preserve the historical wire order and omit Zod's unadvertised safe-integer maximum. */
export function projectRimoraKnowledgeListWire(schema: JsonSchema): JsonSchema {
  delete schema.properties!.offset.maximum;
  return { type: schema.type, additionalProperties: schema.additionalProperties, properties: schema.properties };
}
