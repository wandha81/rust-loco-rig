import type { AgentCreateInput, AgentUpdateInput } from "@/features/agents";
import { z } from "zod";
import { argumentObject, InvalidToolArgumentError, type JsonSchema } from "@/ai/tools/contracts";
import { RANKS, isRank, type Rank } from "@/shared/rank";;
import { parsePositiveInt, parseText } from "./input-utils";
import { DIRECTIVE_MAX, cleanSteerText, steerRejection } from "@/features/chat";;

const AGENT_TIERS = ["employee", "management", "c_level"] as const;
const AGENT_GENDERS = ["feminine", "masculine", "neutral"] as const;

function parseCreate(value: unknown): AgentCreateInput {
  const input = argumentObject(value, ["name", "title", "department", "tier", "rank", "gender", "persona"]);
  const name = parseText(input.name, "name", 2, 60);
  const title = parseText(input.title, "title", 2, 80);
  const department = parseText(input.department, "department", 2, 60);
  if (typeof input.tier !== "string" || !(AGENT_TIERS as readonly string[]).includes(input.tier)) {
    throw new InvalidToolArgumentError("tier must be employee, management, or c_level");
  }
  let rank: Rank | undefined;
  if (input.rank !== undefined) {
    if (!isRank(input.rank) || input.rank === "ceo") {
      throw new InvalidToolArgumentError("rank must be a non-CEO company rank");
    }
    rank = input.rank;
  }
  let gender: (typeof AGENT_GENDERS)[number] | undefined;
  if (input.gender !== undefined) {
    if (typeof input.gender !== "string" || !(AGENT_GENDERS as readonly string[]).includes(input.gender)) {
      throw new InvalidToolArgumentError("gender must be feminine, masculine, or neutral");
    }
    gender = input.gender as (typeof AGENT_GENDERS)[number];
  }
  const persona = input.persona === undefined ? undefined : parseText(input.persona, "persona", 0, 1200);
  return {
    name,
    title,
    department,
    tier: input.tier as AgentCreateInput["tier"],
    ...(rank !== undefined ? { rank } : {}),
    ...(gender !== undefined ? { gender } : {}),
    ...(persona !== undefined ? { persona } : {}),
  };
}

function parseUpdate(value: unknown): AgentUpdateInput {
  const input = argumentObject(value, ["id", "name", "title", "department", "rank", "persona", "skillIds", "directive"]);
  const out: AgentUpdateInput = { id: parsePositiveInt(input.id, "id") };
  if (Object.hasOwn(input, "name")) out.name = parseText(input.name, "name", 2, 60);
  if (Object.hasOwn(input, "title")) out.title = parseText(input.title, "title", 2, 80);
  if (Object.hasOwn(input, "department")) out.department = parseText(input.department, "department", 2, 60);
  if (Object.hasOwn(input, "rank")) {
    if (!isRank(input.rank)) throw new InvalidToolArgumentError("rank is not a valid company rank");
    out.rank = input.rank;
  }
  if (Object.hasOwn(input, "persona")) out.persona = parseText(input.persona, "persona", 0, 1200);
  if (Object.hasOwn(input, "skillIds")) {
    if (!Array.isArray(input.skillIds) || input.skillIds.length > 50) {
      throw new InvalidToolArgumentError("skillIds must be an array of up to 50 positive integers");
    }
    out.skillIds = [...new Set(input.skillIds.map((item) => parsePositiveInt(item, "skillIds[]")))];
  }
  if (Object.hasOwn(input, "directive")) {
    if (typeof input.directive !== "string") throw new InvalidToolArgumentError("directive must be text");
    const cleaned = cleanSteerText(input.directive);
    const rejection = steerRejection(cleaned, DIRECTIVE_MAX);
    if (rejection) throw new InvalidToolArgumentError(rejection);
    out.directive = cleaned;
  }
  if (Object.keys(out).length === 1) throw new InvalidToolArgumentError("Provide at least one field to update");
  return out;
}

const profile = {
  name: z.string().min(2).max(60),
  title: z.string().min(2).max(80),
  department: z.string().min(2).max(60),
};

export const rimoraAgentsCreateInput = z.preprocess(parseCreate, z.strictObject({
  ...profile,
  tier: z.enum(AGENT_TIERS),
  rank: z.enum(RANKS.filter(rank => rank !== "ceo")).optional(),
  gender: z.enum(AGENT_GENDERS).optional(),
  persona: z.string().max(1200).optional(),
}));

export const rimoraAgentsUpdateInput = z.preprocess(parseUpdate, z.strictObject({
  id: z.number().int().min(1),
  name: profile.name.optional(),
  title: profile.title.optional(),
  department: profile.department.optional(),
  rank: z.enum(RANKS).optional(),
  persona: z.string().max(1200).optional(),
  skillIds: z.array(z.number().int().min(1)).optional(),
  directive: z.string().max(DIRECTIVE_MAX).optional(),
}));

/** The wire contract omits safe integer maxima even for nested skill IDs. */
export function projectAgentWire(schema: JsonSchema): JsonSchema {
  if (schema.properties?.id) {
    delete schema.properties.id.maximum;
    delete schema.properties.skillIds.items!.maximum;
  }
  return { type: schema.type, additionalProperties: schema.additionalProperties, required: schema.required, properties: schema.properties };
}
