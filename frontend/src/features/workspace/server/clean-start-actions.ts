"use server";

import { z } from "zod";
import { staffAccess } from "@/features/identity";
import { DEMO_MODE_DESTRUCTIVE_REFUSAL } from "@/platform/auth/session-rules";
import { demoRefusal } from "@/platform/actions/access";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/shared/result";
import { CLEAN_START_INPUT_REFUSAL, startCleanEnterprise as startClean } from "../application/clean-start";
import { cleanStartDeps } from "./clean-start-deps";

// The published surface never narrowed this input; the shared validator owns the rules and the
// demo refusal still comes first, before the input is read.
const cleanStartInput = z.transform((raw: { scope: string; confirm: string }) => raw);

const start = defineAction({
  access: demoRefusal(staffAccess, DEMO_MODE_DESTRUCTIVE_REFUSAL),
  input: cleanStartInput,
  invalid: CLEAN_START_INPUT_REFUSAL,
  run: (input: { scope: string; confirm: string }) => startClean(input, cleanStartDeps),
  revalidate: [["/", "layout"]],
});

/** Explicit owner-CEO-only transition from the seeded demo into a clean enterprise. */
export async function startCleanEnterprise(input: { scope: string; confirm: string }): Promise<ActionResult> {
  return start(input);
}
