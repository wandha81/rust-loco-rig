import { z } from "zod";
import { argumentObject, type JsonSchema } from "@/ai/tools/contracts";

function parseEmpty(value: unknown): Record<string, never> {
  argumentObject(value, []);
  return {};
}

export const rimoraWorkflowsListInput = z.preprocess(parseEmpty, z.strictObject({}));

/** Wire projection, matching the other rimora input modules. `required` is omitted when the
 * source schema leaves it undefined (empty-object inputs), so the wire schema stays JSON-clean. */
export function projectRimoraWorkflowsWire(schema: JsonSchema): JsonSchema {
  const { type, additionalProperties, required, properties } = schema;
  const wire: JsonSchema = { type, additionalProperties, properties };
  if (required) wire.required = required;
  return wire;
}
