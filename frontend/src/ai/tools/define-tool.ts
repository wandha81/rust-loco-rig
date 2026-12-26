import { z } from "zod";
import type { JsonSchema, RegisteredTool } from "@/ai/tools/contracts";

/** Derive both public input documentation and runtime parsing from one object schema. */
export function defineTool<Input extends z.ZodType, Result>(
  definition: Omit<RegisteredTool<z.output<Input>, Result>, "inputJsonSchema" | "parseInput"> & {
    input: Input;
    projectWireSchema?: (schema: JsonSchema) => JsonSchema;
    mapValidationError?: (error: z.ZodError) => Error;
  },
): RegisteredTool<z.output<Input>, Result> {
  const { input, projectWireSchema, mapValidationError, ...tool } = definition;
  const generated = z.toJSONSchema(input, { io: "input" });
  // The existing provider/MCP contracts do not advertise a dialect URI.
  delete generated.$schema;
  const schema = generated as JsonSchema;
  return {
    ...tool,
    inputJsonSchema: projectWireSchema ? projectWireSchema(schema) : schema,
    parseInput: (value) => {
      if (!mapValidationError) return input.parse(value);
      const parsed = input.safeParse(value);
      if (!parsed.success) throw mapValidationError(parsed.error);
      return parsed.data;
    },
  };
}
