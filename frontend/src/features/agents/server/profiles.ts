import "server-only";
import { z } from "zod";
import type { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import { normalizeHexColor, validateAgentColors, validateAvatarInput } from "@/shared/avatar";
import { createStaffAgent, saveProfile, validateProfileEdit, type ProfileRepository } from "../application/profiles";
import type { AgentPatch, CreateAgentInput } from "../domain/profile";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.agents.server.profiles");
const integer = z.number().refine(Number.isInteger);
const trimmed = (limit: number) => z.string().catch("").transform(value => value.trim().slice(0, limit));
const color = (fallback: string) => z.string().transform(value => normalizeHexColor(value, fallback)).optional();
// Invalid minutes must fail the later field checks, not mask a missing/retired target or another field.
const minutes = integer.catch(-1);
const edit = z.preprocess(({ id, input }: { id: number; input: AgentPatch }, ctx) => {
  const problem = validateAvatarInput(input?.gender, input?.avatar) ?? validateAgentColors(input);
  if (problem) {
    ctx.addIssue({ code: "custom", message: problem });
    return z.NEVER;
  }
  return { id, input };
}, z.object({
  id: z.custom<number>(Number.isInteger, "Unknown agent."),
  // Explicitly pick editable fields. Never forward a client-provided owner, tier, desk or rank.
  input: z.object({
    name: trimmed(60), department: trimmed(60), title: trimmed(80), persona: trimmed(1200),
    gender: z.string(), avatar: z.string(),
    shirtColor: color("#3b82f6"), hairColor: color("#352922"), accent: color("#4fcb9b"),
    modelId: integer.nullable().catch(null),
    skillIds: z.preprocess(value => Array.isArray(value) ? [...new Set(value.filter(Number.isInteger))] : [], z.array(integer)),
    shiftStartMin: minutes, breakStartMin: minutes, overtimeMinutes: minutes,
    lunchVenue: z.enum(["restaurant", "cafeteria"]).catch("cafeteria"),
    breakfast: z.coerce.boolean(), smoker: z.coerce.boolean(),
  }),
}));

const required = "Enter a bot name and role, and choose a staff tier.";
const creation = z.preprocess((input: CreateAgentInput) => ({
  name: input?.name, title: input?.title, department: input?.department, tier: input?.tier, gender: input?.gender,
}), z.object({
  name: trimmed(60).pipe(z.string().min(2, required)),
  title: trimmed(80).pipe(z.string().min(2, required)),
  department: trimmed(60),
  tier: z.enum(["employee", "management", "c_level"], { error: required }),
  gender: z.transform((value: string, ctx) => {
    const problem = validateAvatarInput(value, "");
    if (!problem) return value;
    ctx.addIssue({ code: "custom", message: problem });
    return z.NEVER;
  }).optional(),
}));

export function profileHandlers(access: typeof staffAccess, repo: ProfileRepository) {
  return {
    update: defineAction({
      access, input: edit, invalid: error => ({ ok: false, error: error.issues[0].message }),
      validate: ({ id, input }) => validateProfileEdit(id, input, repo),
      run: ({ id, input }) => saveProfile(id, input, repo),
      revalidate: [["/", "layout"]],
      unexpected(err) {
        log.error("updateagent_failed", { error: err });
        return { ok: false, error: "The changes could not be saved. Please try again." };
      },
    }),
    create: defineAction({
      access, input: creation, invalid: error => ({ ok: false, error: error.issues[0].message }),
      run: input => createStaffAgent(input, repo),
      revalidate: [["/", "layout"]],
      unexpected(err) {
        log.error("createagent_failed", { error: err });
        return { ok: false, error: "The new bot could not be created." };
      },
    }),
  };
}
