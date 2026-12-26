"use server";

import { z } from "zod";
import { staffAccess } from "@/features/identity";
import { CONTEXT_TITLE_MAX, NOTES_MAX } from "../domain/context";
import { defineAction } from "@/platform/actions/define-action";
import type { SkillDTO } from "../domain/knowledge-dto";
import type { ActionResult } from "@/shared/result";
import {
  CONTEXT_FIELDS_REFUSAL,
  UNKNOWN_CONTEXT_REFUSAL,
  removeContextDocument,
  saveContextDocument,
  saveSharedContext as saveShared,
} from "../application/contexts";
import type { ContextDraft, ContextSaveInput, SharedContextInput } from "../application/contexts";
import { createSkill, removeSkill, upsertSkill } from "../application/skills";
import type { SkillDraft } from "../application/skills";
import { contextDeps, skillDeps } from "./deps";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.knowledge.server.actions");
const clean = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const layout = [["/", "layout"]] as const;
const ctxInvalid = "Check the highlighted fields.";

// The published surfaces never narrowed these inputs; the record helper and the shared
// validators own the rules, so the pipeline passes the values through as it found them.
const skillInput = z.transform((raw: SkillDraft) => raw);
const newSkillInput = z.transform((raw: { name: string; category: string }) => raw);
const skillId = z.transform((raw: unknown) => raw as number);

const contextInput = z.transform((raw: { id?: number | null; title: string; body: string; audience: string }): ContextSaveInput => ({
  id: raw.id == null || !Number.isInteger(raw.id) ? null : raw.id,
  title: clean(raw.title, CONTEXT_TITLE_MAX),
  body: typeof raw.body === "string" ? raw.body.replace(/\r\n/g, "\n") : "",
  audience: typeof raw.audience === "string" ? raw.audience.trim() : "",
}));

const sharedInput = z.transform((raw: { notes: string; includeProjects: boolean; includeActivity: boolean; includeMeetings: boolean }): SharedContextInput => ({
  notes: typeof raw.notes === "string" ? raw.notes.replace(/\r\n/g, "\n").slice(0, NOTES_MAX) : "",
  includeProjects: raw.includeProjects,
  includeActivity: raw.includeActivity,
  includeMeetings: raw.includeMeetings,
}));

const contextId = z.transform((raw: unknown, ctx) => {
  if (typeof raw === "number" && Number.isInteger(raw)) return raw;
  ctx.addIssue({ code: "custom", message: UNKNOWN_CONTEXT_REFUSAL });
  return z.NEVER;
});

const add = defineAction({
  access: staffAccess,
  input: newSkillInput,
  invalid: ctxInvalid,
  run: (input: { name: string; category: string }) => createSkill(input, skillDeps),
  revalidate: layout,
});

const save = defineAction({
  access: staffAccess,
  input: skillInput,
  invalid: ctxInvalid,
  run: (input: SkillDraft) => upsertSkill(input, skillDeps),
  revalidate: layout,
});

const remove = defineAction({
  access: staffAccess,
  input: skillId,
  invalid: "Unknown skill.",
  run: (id: number) => removeSkill(id, skillDeps),
  revalidate: layout,
});

const saveDocument = defineAction({
  access: staffAccess,
  input: contextInput,
  invalid: CONTEXT_FIELDS_REFUSAL,
  run: (input: ContextSaveInput) => saveContextDocument(input, contextDeps),
  revalidate: layout,
  unexpected(error) {
    log.error("savecontext_failed", { error: error });
    return { ok: false, error: "The context could not be saved. Please try again." };
  },
});

const removeDocument = defineAction({
  access: staffAccess,
  input: contextId,
  invalid: UNKNOWN_CONTEXT_REFUSAL,
  run: (id: number) => removeContextDocument(id, contextDeps),
  revalidate: layout,
  unexpected(error) {
    log.error("deletecontext_failed", { error: error });
    return { ok: false, error: "The context could not be removed. Please try again." };
  },
});

const saveSharedContextValue = defineAction({
  access: staffAccess,
  input: sharedInput,
  invalid: ctxInvalid,
  run: (input: SharedContextInput) => saveShared(input, contextDeps),
  revalidate: layout,
  unexpected(error) {
    log.error("savesharedcontext_failed", { error: error });
    return { ok: false, error: "The shared context could not be saved. Please try again." };
  },
});

/** Creates a skill that starts empty; the console adds the definition in a second write. */
export async function addSkill(input: { name: string; category: string }): Promise<ActionResult<SkillDTO>> {
  return add(input);
}

/**
 * Creates a skill, or updates it in place when `id` is given. The definition is what the
 * bot is told to do with the skill, so it is validated by the record helper rather than in
 * each page. An optional `skillFile` carries the raw text of an uploaded SKILL.md.
 */
export async function saveSkill(input: SkillDraft): Promise<ActionResult<SkillDTO>> {
  return save(input);
}

/** Removes a skill and every assignment of it; the bots and their other skills stay. */
export async function deleteSkill(id: number): Promise<ActionResult> {
  return remove(id);
}

/** Creates or updates one Markdown context document, scoped to a minimum rank. */
export async function saveContext(input: {
  id?: number | null;
  title: string;
  body: string;
  audience: string;
}): Promise<ActionResult<{ id: number }>> {
  return saveDocument(input);
}

/** Removes one context document. */
export async function deleteContext(id: number): Promise<ActionResult> {
  return removeDocument(id);
}

/**
 * Saves the one shared context every bot receives: the CEO's Markdown preamble and which
 * live sections to append. Stored as a single `assistant_settings` row.
 */
export async function saveSharedContext(input: {
  notes: string;
  includeProjects: boolean;
  includeActivity: boolean;
  includeMeetings: boolean;
}): Promise<ActionResult> {
  return saveSharedContextValue(input);
}

export type { ContextDraft };
