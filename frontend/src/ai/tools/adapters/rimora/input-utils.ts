import { InvalidToolArgumentError } from "@/ai/tools/contracts";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parsePositiveInt(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new InvalidToolArgumentError(`${label} must be a positive whole number`);
  }
  return value;
}

export function parseOptionalInt(value: unknown, label: string, min: number, max: number): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new InvalidToolArgumentError(`${label} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

export function parseText(value: unknown, label: string, min: number, max: number): string {
  if (typeof value !== "string") throw new InvalidToolArgumentError(`${label} must be text`);
  const cleaned = value.replace(/\r\n/g, "\n").trim();
  if (cleaned.length < min || cleaned.length > max) {
    throw new InvalidToolArgumentError(`${label} must contain ${min}–${max} characters`);
  }
  return cleaned;
}

export function parseDate(value: unknown, label: string): string {
  if (typeof value !== "string" || !DATE_RE.test(value.trim()) || Number.isNaN(Date.parse(`${value.trim()}T00:00:00Z`))) {
    throw new InvalidToolArgumentError(`${label} must be a valid YYYY-MM-DD date`);
  }
  return value.trim();
}

export const PAGINATION_MAX = 50;

export function parsePagination(input: Record<string, unknown>): { limit: number; offset: number } {
  const limit = parseOptionalInt(input.limit, "limit", 1, PAGINATION_MAX) ?? 25;
  const offset = parseOptionalInt(input.offset, "offset", 0, 1_000_000) ?? 0;
  return { limit, offset };
}
