import type { JsonSchema } from "@/shared/model";

/**
 * A compact, generated contract line for a tool description.
 *
 * The tool's `inputJsonSchema` is the source of truth for required fields. This helper turns
 * its `required` array into one short sentence so provider prompts and chat suggestions always
 * show the mandatory parameters even when the human-written description is truncated.
 */

const MAX_SUMMARY_LENGTH = 140;

function requiredNames(schema: JsonSchema): string[] {
  if (!Array.isArray(schema.required)) return [];
  return [...new Set(schema.required.filter((name) => typeof name === "string" && name.trim()))].slice(0, 12);
}

function propertyLabel(property: JsonSchema | undefined): string {
  if (!property) return "";
  if (Array.isArray(property.enum) && property.enum.length > 0) {
    const values = property.enum.slice(0, 4).map((value) => String(value));
    return `one of ${values.join(", ")}${property.enum.length > values.length ? ", …" : ""}`;
  }
  const type = Array.isArray(property.type) ? property.type.join("|") : String(property.type);
  if (type === "string" && property.minLength !== undefined) {
    return property.maxLength !== undefined
      ? `string, ${property.minLength}–${property.maxLength} chars`
      : `string, min ${property.minLength} chars`;
  }
  if ((type === "integer" || type === "number") && property.minimum !== undefined) {
    return `${type}, min ${property.minimum}`;
  }
  return type || "";
}

function formatSummary(parts: string[]): string {
  if (parts.length === 0) return "Required parameters: none.";
  const build = (entries: string[]): string => `Required parameters: ${entries.join(", ")}.`;
  let summary = build(parts);
  if (summary.length <= MAX_SUMMARY_LENGTH) return summary;

  // Prefer names over type details, then trim to a bounded list with an ellipsis.
  const names = parts.map((part) => part.split(" (")[0]);
  summary = build(names);
  if (summary.length <= MAX_SUMMARY_LENGTH) return summary;

  const kept: string[] = [];
  for (const name of names) {
    const next = kept.length ? `${kept.join(", ")}, ${name}` : name;
    if (`Required parameters: ${next}.`.length > MAX_SUMMARY_LENGTH - 1) break;
    kept.push(name);
  }
  return `Required parameters: ${kept.length ? `${kept.join(", ")}, …` : "…"}.`;
}

export function toolContractSummary(schema: JsonSchema): string {
  const required = requiredNames(schema);
  if (required.length === 0) return "Required parameters: none.";
  const rich = required.map((name) => {
    const label = propertyLabel(schema.properties?.[name]);
    return label ? `${name} (${label})` : name;
  });
  return formatSummary(rich);
}

/**
 * Compose a tool description with the generated required-parameter section.
 *
 * The section is appended after the human-written description. When the combined text exceeds
 * the provider bound, the prose is shortened first so the mandatory fields always survive.
 */
export function composeToolDescription(
  description: string,
  schema: JsonSchema,
  maxLength: number,
): string {
  const base = description.trim();
  if (/required parameters:/i.test(base)) return base.slice(0, maxLength);
  const summary = toolContractSummary(schema);
  if (!base) return summary.slice(0, maxLength);
  const room = Math.max(0, maxLength - summary.length - 1);
  if (base.length <= room) return `${base} ${summary}`.slice(0, maxLength);
  return `${base.slice(0, room).trimEnd()} ${summary}`.trim().slice(0, maxLength);
}
