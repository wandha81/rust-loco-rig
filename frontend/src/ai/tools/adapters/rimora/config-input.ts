import { z } from "zod";
import { validateMaxProjectsPerStaff } from "@/features/projects";
import type { ConfigUpdateInput } from "@/features/workspace";
import { validateDepartments } from "@/features/workspace";
import { normalizeUserAgent } from "@/platform/ai/request-shaping";
import { argumentObject, InvalidToolArgumentError, type JsonSchema } from "@/ai/tools/contracts";
import { parseDate, parseText } from "./input-utils";

const DRESS_STYLES = ["standard", "casual", "formal", "batik", "festive"] as const;

function parseConfigGet(value: unknown): Record<string, never> {
  argumentObject(value, []);
  return {};
}

function parseConfigUpdate(value: unknown): ConfigUpdateInput {
  const input = argumentObject(value, ["masterPrompt", "maxProjectsPerStaff", "departments", "defaultUserAgent", "dressCodeDay"]);
  const out: ConfigUpdateInput = {};
  if (Object.hasOwn(input, "masterPrompt")) {
    out.masterPrompt = parseText(input.masterPrompt, "masterPrompt", 20, 1600);
  }
  if (Object.hasOwn(input, "maxProjectsPerStaff")) {
    const checked = validateMaxProjectsPerStaff(input.maxProjectsPerStaff);
    if (checked.error || checked.value === undefined) throw new InvalidToolArgumentError(checked.error ?? "Invalid maxProjectsPerStaff");
    out.maxProjectsPerStaff = checked.value;
  }
  if (Object.hasOwn(input, "departments")) {
    const checked = validateDepartments(input.departments);
    if (checked.error || !checked.departments) throw new InvalidToolArgumentError(checked.error ?? "Invalid departments");
    out.departments = checked.departments;
  }
  if (Object.hasOwn(input, "defaultUserAgent")) {
    if (typeof input.defaultUserAgent !== "string" || input.defaultUserAgent.length > 200) {
      throw new InvalidToolArgumentError("defaultUserAgent must be text up to 200 characters");
    }
    out.defaultUserAgent = normalizeUserAgent(input.defaultUserAgent);
  }
  if (Object.hasOwn(input, "dressCodeDay")) {
    const dc = argumentObject(input.dressCodeDay, ["action", "date", "label", "style"]);
    const date = parseDate(dc.date, "dressCodeDay.date");
    if (dc.action === "remove") {
      out.dressCodeDay = { action: "remove", date };
    } else if (dc.action === "upsert") {
      const label = parseText(dc.label, "dressCodeDay.label", 2, 80);
      const style = typeof dc.style === "string" ? dc.style : "standard";
      if (!(DRESS_STYLES as readonly string[]).includes(style)) {
        throw new InvalidToolArgumentError("dressCodeDay.style is not supported");
      }
      out.dressCodeDay = { action: "upsert", date, label, style };
    } else {
      throw new InvalidToolArgumentError("dressCodeDay.action must be upsert or remove");
    }
  }
  if (Object.keys(out).length === 0) throw new InvalidToolArgumentError("Provide at least one configuration field to update");
  return out;
}

export const rimoraConfigGetInput = z.preprocess(parseConfigGet, z.strictObject({}));

// The preprocessor requires label and resolves style for upsert only.
export const rimoraConfigUpdateInput = z.preprocess(parseConfigUpdate, z.strictObject({
  masterPrompt: z.string().min(20).max(1600).optional(),
  maxProjectsPerStaff: z.number().int().min(1).max(20).optional(),
  departments: z.array(z.strictObject({
    id: z.number().int(),
    name: z.string().min(2).max(60),
    requiredBots: z.number().int().min(0).max(200),
  })).optional(),
  defaultUserAgent: z.string().max(200).optional(),
  dressCodeDay: z.strictObject({
    action: z.enum(["upsert", "remove"]),
    date: z.string(),
    label: z.string().min(2).max(80).optional(),
    style: z.enum(DRESS_STYLES).optional(),
  }).optional(),
}).transform(input => input as ConfigUpdateInput));

/** Match the original provider key order, including both nested objects. */
export function projectConfigWire(schema: JsonSchema): JsonSchema {
  const { type, additionalProperties, properties } = schema;
  function nested(value: JsonSchema): JsonSchema {
    const { type, additionalProperties, required, properties } = value;
    return { type, additionalProperties, required, properties };
  }
  if (properties?.departments) {
    properties.departments.items = nested(properties.departments.items!);
    properties.dressCodeDay = nested(properties.dressCodeDay);
  }
  return { type, additionalProperties, properties };
}
