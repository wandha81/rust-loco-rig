import { z } from "zod";
import { MAX_SKILL_CATEGORY, MAX_SKILL_DEFINITION, MAX_SKILL_NAME, isSkillSlug, validateSkillInput } from "@/features/knowledge";
import { argumentObject, InvalidToolArgumentError, type JsonSchema } from "@/ai/tools/contracts";
import { parsePositiveInt, parseText } from "./input-utils";
import type { SkillCreateInput, SkillUpdateInput } from "@/features/knowledge";
export type { SkillCreateInput, SkillUpdateInput } from "@/features/knowledge";

function parseSkillsCreate(value: unknown) {
  const input = argumentObject(value, ["name", "category", "definition"]);
  const validated = validateSkillInput(input);
  if (validated.error) throw new InvalidToolArgumentError(Object.values(validated.fields).join(" ") || validated.error);
  return validated.value;
}

function parseSkillsUpdate(value: unknown) {
  const input = argumentObject(value, ["id", "name", "category", "definition"]);
  const id = parsePositiveInt(input.id, "id");
  const out: SkillUpdateInput = { id };
  if (Object.hasOwn(input, "name")) out.name = parseText(input.name, "name", 2, MAX_SKILL_NAME);
  if (Object.hasOwn(input, "category")) out.category = parseText(input.category, "category", 1, MAX_SKILL_CATEGORY);
  if (Object.hasOwn(input, "definition")) {
    if (typeof input.definition !== "string" || input.definition.length > MAX_SKILL_DEFINITION) {
      throw new InvalidToolArgumentError(`definition must be text up to ${MAX_SKILL_DEFINITION} characters`);
    }
    out.definition = input.definition.replace(/\r/g, "").trim();
  }
  if (out.name === undefined && out.category === undefined && out.definition === undefined) {
    throw new InvalidToolArgumentError("Provide at least one field to update");
  }
  return out;
}

function parseSkillsActivate(value: unknown) {
  const input = argumentObject(value, ["slug"]);
  if (typeof input.slug !== "string" || !isSkillSlug(input.slug)) throw new InvalidToolArgumentError("slug must be a lowercase skill slug (digits, lowercase letters, hyphens).");
  return { slug: input.slug };
}

const name = z.string().min(2).max(MAX_SKILL_NAME);
const category = z.string().max(MAX_SKILL_CATEGORY);
const definition = z.string().max(MAX_SKILL_DEFINITION);

export const rimoraSkillsCreateInput = z.preprocess(parseSkillsCreate, z.strictObject({
  name, category: category.optional(), definition: definition.optional(),
}).transform((input) => input as SkillCreateInput));
export const rimoraSkillsUpdateInput = z.preprocess(parseSkillsUpdate, z.strictObject({
  id: z.number().int().min(1), name: name.optional(), category: category.optional(), definition: definition.optional(),
}));
export const rimoraSkillsActivateInput = z.preprocess(parseSkillsActivate, z.strictObject({ slug: z.string().min(1).max(64) }));

export function projectRimoraSkillRequiredWire(schema: JsonSchema): JsonSchema {
  return { type: schema.type, additionalProperties: schema.additionalProperties, required: schema.required, properties: schema.properties };
}
export function projectRimoraSkillUpdateWire(schema: JsonSchema): JsonSchema {
  delete schema.properties!.id.maximum;
  return projectRimoraSkillRequiredWire(schema);
}
