import { z } from "zod";
import type { BudgetSetInput, FinanceEntryAddInput } from "@/features/finance";
import { FINANCE_CATEGORIES, MAX_MONEY_MINOR, REVENUE_STREAMS } from "@/features/finance";
import { argumentObject, InvalidToolArgumentError, type JsonSchema } from "@/ai/tools/contracts";
import { parsePositiveInt, parseOptionalInt, parseText, parseDate } from "./input-utils";

function parseFinanceSummary(value: unknown): { projectId?: number } {
  const input = argumentObject(value, ["projectId"]);
  return input.projectId === undefined ? {} : { projectId: parsePositiveInt(input.projectId, "projectId") };
}

function parseFinanceBudgetSet(value: unknown): BudgetSetInput {
  const input = argumentObject(value, ["projectId", "budgetMinor", "ratePerPointMinor", "note"]);
  const projectId = parsePositiveInt(input.projectId, "projectId");
  const budgetMinor = parseOptionalInt(input.budgetMinor, "budgetMinor", 0, MAX_MONEY_MINOR);
  const ratePerPointMinor = parseOptionalInt(input.ratePerPointMinor, "ratePerPointMinor", 0, MAX_MONEY_MINOR);
  if (budgetMinor === undefined || ratePerPointMinor === undefined) {
    throw new InvalidToolArgumentError("budgetMinor and ratePerPointMinor are required whole numbers");
  }
  const note = input.note === undefined ? "" : parseText(input.note, "note", 0, 300);
  return { projectId, budgetMinor, ratePerPointMinor, note };
}

function parseFinanceEntryAdd(value: unknown): FinanceEntryAddInput {
  const input = argumentObject(value, ["kind", "projectId", "categoryOrStream", "description", "amountMinor", "date"]);
  if (input.kind !== "cost" && input.kind !== "revenue") {
    throw new InvalidToolArgumentError("kind must be cost or revenue");
  }
  const projectId = parsePositiveInt(input.projectId, "projectId");
  const cat = typeof input.categoryOrStream === "string" ? input.categoryOrStream.trim() : "";
  if (input.kind === "cost" && !(FINANCE_CATEGORIES as readonly string[]).includes(cat)) {
    throw new InvalidToolArgumentError(`categoryOrStream must be one of: ${FINANCE_CATEGORIES.join(", ")}`);
  }
  if (input.kind === "revenue" && !(REVENUE_STREAMS as readonly string[]).includes(cat)) {
    throw new InvalidToolArgumentError(`categoryOrStream must be one of: ${REVENUE_STREAMS.join(", ")}`);
  }
  const description = parseText(input.description, "description", 2, 300);
  const amountMinor = parseOptionalInt(input.amountMinor, "amountMinor", -MAX_MONEY_MINOR, MAX_MONEY_MINOR);
  if (amountMinor === undefined || amountMinor === 0) {
    throw new InvalidToolArgumentError("amountMinor must be a non-zero integer");
  }
  if (amountMinor < 0 && cat !== "adjustment") {
    throw new InvalidToolArgumentError("Negative amounts are allowed only with categoryOrStream = adjustment");
  }
  const date = parseDate(input.date, "date");
  return { kind: input.kind, projectId, categoryOrStream: cat, description, amountMinor, date };
}

const projectId = z.number().int().min(1);
export const financeSummaryInput = z.preprocess(parseFinanceSummary, z.strictObject({ projectId: projectId.optional() }));
export const financeBudgetSetInput = z.preprocess(parseFinanceBudgetSet, z.strictObject({
  projectId,
  budgetMinor: z.number().int().min(0).max(MAX_MONEY_MINOR).describe("Whole IDR rupiah."),
  ratePerPointMinor: z.number().int().min(0).max(MAX_MONEY_MINOR).describe("Whole IDR per story point."),
  note: z.string().max(300).optional(),
}).transform(input => ({ ...input, note: input.note ?? "" })));
export const financeEntryAddInput = z.preprocess(parseFinanceEntryAdd, z.strictObject({
  kind: z.enum(["cost", "revenue"]),
  projectId,
  categoryOrStream: z.string().describe("Cost category or revenue stream."),
  description: z.string().min(2).max(300),
  amountMinor: z.number().int().min(-MAX_MONEY_MINOR).max(MAX_MONEY_MINOR),
  date: z.string().describe("YYYY-MM-DD"),
}));

export function projectFinanceWire({ type, additionalProperties, required, properties }: JsonSchema): JsonSchema {
  delete properties!.projectId.maximum;
  return { type, additionalProperties, ...(required ? { required } : {}), properties };
}
