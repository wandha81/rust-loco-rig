import { z } from "zod";
import type { JsonSchema } from "@/ai/tools/contracts";

/** Normalize before validation: the provider contract omits defaults and advertises
 * stricter limits than some accepted inputs. Keep the existing first-error order. */
export function vendorInput<Args>(fields: z.ZodRawShape, normalize: (value: unknown) => Args) {
  return z.preprocess(normalize, z.strictObject(fields).transform(value => value as Args));
}

/** Legacy MCP IDs have no published maximum; their parsers still require safe integers. */
export function projectVendorWire({ type, additionalProperties, required, properties }: JsonSchema): JsonSchema {
  for (const field of Object.values(properties!)) {
    if (field.maximum === Number.MAX_SAFE_INTEGER) delete field.maximum;
  }
  return { type, additionalProperties, ...(required ? { required } : {}), properties };
}
