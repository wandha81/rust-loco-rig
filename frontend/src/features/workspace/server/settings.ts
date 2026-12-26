import "server-only";
import { z } from "zod";
import type { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import { removeDressCodeDay, saveDressCodeDay, saveDepartments, type SettingsRepository } from "../application/settings";
import { DRESS_STYLES, validISODate } from "../domain/dress-code";
import { validateDepartments } from "../domain/departments";
import { validateOrganizationUnits } from "../domain/organizations";
import { saveOrganizationUnits } from "../infrastructure/organization-units";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.workspace.server.settings");
// Keep the shared validator's per-entry order; a later malformed item cannot mask an earlier duplicate.
const departmentPlan = z.transform((input, ctx) => {
  const result = validateDepartments(input);
  if (result.departments) return result.departments;
  ctx.addIssue({ code: "custom", message: result.error ?? "The department plan is invalid." });
  return z.NEVER;
});

const organizationUnits = z.transform((input, ctx) => {
  const result = validateOrganizationUnits(input);
  if (result.organizations) return result.organizations;
  ctx.addIssue({ code: "custom", message: result.error ?? "The organization list is invalid." });
  return z.NEVER;
});

export interface DressCodeForm { date: string; label: string; style: string }

const invalidDate = "Choose a valid calendar date.";
const date = z.string({ error: invalidDate }).refine(validISODate, invalidDate);
const dressCodeDay = z.preprocess((input: DressCodeForm) => ({
  date: typeof input.date === "string" ? input.date.trim().slice(0, 10) : "",
  label: typeof input.label === "string" ? input.label.trim().slice(0, 80) : "",
  style: input.style,
}), z.object({
  date,
  label: z.string().min(2, "Give the dress-code day a short label."),
  style: z.enum(DRESS_STYLES, { error: "Choose a supported dress style." }),
}));

export function settingsHandlers(access: typeof staffAccess, repo: SettingsRepository) {
  const revalidate = [["/", "layout"]] as const;
  const invalid = (error: z.ZodError) => ({ ok: false as const, error: error.issues[0].message });
  return {
    saveDepartments: defineAction({
      access, input: departmentPlan, invalid, revalidate,
      run: input => saveDepartments(input, repo),
      unexpected(err) {
        log.error("savedepartments_failed", { error: err });
        return { ok: false, error: "The department plan could not be saved." };
      },
    }),
    saveOrganizationUnits: defineAction({
      access, input: organizationUnits, invalid, revalidate,
      run: input => saveOrganizationUnits(input),
      unexpected(err) {
        log.error("saveorganizationunits_failed", { error: err });
        return { ok: false, error: "The organization hierarchy could not be saved." };
      },
    }),
    saveDressCodeDay: defineAction({
      access, input: dressCodeDay, invalid, revalidate,
      run: input => saveDressCodeDay(input, repo),
      unexpected(err) {
        log.error("savedresscodeday_failed", { error: err });
        return { ok: false, error: "The dress-code day could not be saved." };
      },
    }),
    removeDressCodeDay: defineAction({
      access, input: date, invalid, revalidate,
      run: value => removeDressCodeDay(value, repo),
      unexpected(err) {
        log.error("removedresscodeday_failed", { error: err });
        return { ok: false, error: "The dress-code day could not be removed." };
      },
    }),
  };
}
