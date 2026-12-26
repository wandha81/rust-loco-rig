import { z } from "zod";
import { argumentObject } from "@/ai/tools/contracts";
import { parsePagination, parseText, PAGINATION_MAX } from "./input-utils";

function parseAgentsList(value: unknown) {
  const input = argumentObject(value, ["department", "limit", "offset"]);
  const department = input.department === undefined ? undefined : parseText(input.department, "department", 1, 60);
  return { ...(department ? { department } : {}), ...parsePagination(input) };
}

export const rimoraAgentsListInput = z.preprocess(parseAgentsList, z.strictObject({
  department: z.string().max(60).optional(),
  limit: z.number().int().min(1).max(PAGINATION_MAX).optional(),
  offset: z.number().int().min(0).optional(),
}).transform(input => input as ReturnType<typeof parseAgentsList>));
