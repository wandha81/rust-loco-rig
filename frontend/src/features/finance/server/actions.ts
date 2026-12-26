"use server";

import { z } from "zod";
import { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import {
  isFinanceView,
  validateBudgetInput,
  validateEntryInput,
  validateRevenueInput,
} from "../domain/finance";
import type { FinanceView } from "../domain/types";
import type { ActionResult } from "@/shared/result";
import { upsertProjectBudget } from "../application/budget";
import { appendCostEntry, appendRevenueEntry } from "../application/ledger";
import { switchFinanceView } from "../application/view";
import { financeViewPreference } from "../infrastructure/view";
import { financeDeps } from "./deps";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.finance.server.actions");
const isInt = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);
const highlighted = "Check the highlighted fields.";

/** The shared validators own the field messages and their order, so the action reuses them. */
function reportFields(fields: Record<string, string>, ctx: z.RefinementCtx): void {
  for (const [field, message] of Object.entries(fields)) {
    ctx.addIssue({ code: "custom", path: [field], message });
  }
}

interface BudgetRaw {
  projectId?: unknown;
  budgetMinor?: unknown;
  ratePerPointMinor?: unknown;
  note?: unknown;
}

interface CostRaw {
  projectId?: unknown;
  category?: unknown;
  description?: unknown;
  amountMinor?: unknown;
  incurredOn?: unknown;
}

interface RevenueRaw {
  projectId?: unknown;
  stream?: unknown;
  description?: unknown;
  amountMinor?: unknown;
  recognisedOn?: unknown;
}

const viewInput = z.custom<FinanceView>(isFinanceView);

// Budget fields are checked before the project selector, exactly as the page validator does.
const budgetInput = z.transform((input: BudgetRaw, ctx) => {
  const { value, fields, error } = validateBudgetInput(input);
  if (error) {
    reportFields(fields, ctx);
    return z.NEVER;
  }
  return { ...value, projectId: Number(input?.projectId) };
});

const costInput = z.transform((input: CostRaw, ctx) => {
  const { value, fields, error } = validateEntryInput(input);
  if (error) {
    reportFields(fields, ctx);
    return z.NEVER;
  }
  return value;
});

const revenueInput = z.transform((input: RevenueRaw, ctx) => {
  const { value, fields, error } = validateRevenueInput(input);
  if (error) {
    reportFields(fields, ctx);
    return z.NEVER;
  }
  return value;
});

const listFields = ({ issues }: z.ZodError) =>
  ({ ok: false as const, error: highlighted, fields: Object.fromEntries(issues.map((issue) => [String(issue.path[0]), issue.message])) });

const setView = defineAction({
  access: staffAccess,
  input: viewInput,
  invalid: "Unknown finance view.",
  run: (view: FinanceView) => switchFinanceView(view, financeViewPreference),
  revalidate: [["/finance"], ["/", "layout"]],
  unexpected(err) {
    log.error("setfinanceview_failed", { error: err });
    return { ok: false, error: "The finance view could not be switched. Please try again." };
  },
});

const saveBudget = defineAction({
  access: staffAccess,
  input: budgetInput,
  invalid: listFields,
  validate: ({ projectId }) => (isInt(projectId) ? undefined : { ok: false, error: "Choose a project.", fields: { projectId: "Choose a project." } }),
  run: input => upsertProjectBudget(input, financeDeps),
  revalidate: [["/finance"], ["/audit"]],
  unexpected(err) {
    log.error("saveprojectbudget_failed", { error: err });
    return { ok: false, error: "The budget could not be saved. Please try again." };
  },
});

const addCost = defineAction({
  access: staffAccess,
  input: costInput,
  invalid: listFields,
  run: input => appendCostEntry(input, financeDeps),
  revalidate: [["/finance"], ["/audit"]],
  unexpected(err) {
    log.error("addfinanceentry_failed", { error: err });
    return { ok: false, error: "The cost could not be recorded. Please try again." };
  },
});

const addRevenue = defineAction({
  access: staffAccess,
  input: revenueInput,
  invalid: listFields,
  run: input => appendRevenueEntry(input, financeDeps),
  revalidate: [["/finance"], ["/audit"]],
  unexpected(err) {
    log.error("addrevenueentry_failed", { error: err });
    return { ok: false, error: "The revenue could not be recorded. Please try again." };
  },
});

/** Switches which finance viewpoint is open. A simulation control, not authentication. */
export async function setFinanceView(view: string): Promise<ActionResult<{ view: FinanceView }>> {
  return setView(view);
}

/** Creates or updates a project's approved budget and labour rate. */
export async function saveProjectBudget(input: {
  projectId: number;
  budgetMinor: number | string;
  ratePerPointMinor: number | string;
  note: string;
}): Promise<ActionResult> {
  return saveBudget(input);
}

/** Appends one cost row. The ledger is append-only; corrections are `adjustment` rows. */
export async function addFinanceEntry(input: {
  projectId: number;
  category: string;
  description: string;
  amountMinor: number | string;
  incurredOn: string;
}): Promise<ActionResult<{ id: number }>> {
  return addCost(input);
}

/** Appends one revenue row. Recording revenue is CEO/CFO only. */
export async function addRevenueEntry(input: {
  projectId: number;
  stream: string;
  description: string;
  amountMinor: number | string;
  recognisedOn: string;
}): Promise<ActionResult<{ id: number }>> {
  return addRevenue(input);
}
