import { InvalidToolArgumentError } from "@/ai/tools/contracts";

export const FILE_PATH_MAX = 255;
const RESERVED_WINDOWS_NAME = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i;

export interface PathInput {
  path: string;
}
export function parsePath(value: unknown, field = "path"): string {
  if (typeof value !== "string" || value.length < 1 || value.length > FILE_PATH_MAX) {
    throw new InvalidToolArgumentError(`${field} must be 1–${FILE_PATH_MAX} characters`);
  }
  if (value.startsWith("/") || value.includes("\\")) {
    throw new InvalidToolArgumentError("Path escapes toolspace.");
  }
  if (/[\0\n\r]/.test(value)) throw new InvalidToolArgumentError(`${field} contains a control character`);
  const segments = value.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new InvalidToolArgumentError("Path escapes toolspace.");
  }
  if (segments.some((segment) => RESERVED_WINDOWS_NAME.test(segment))) {
    throw new InvalidToolArgumentError(`${field} contains a reserved name`);
  }
  if (segments.some((segment) => segment.toLowerCase() === ".git" || segment.toLowerCase() === ".trash" || segment.toLowerCase().startsWith(".tooling-"))) {
    throw new InvalidToolArgumentError(`${field} targets a reserved toolspace location`);
  }
  return value;
}

export function parseString(value: unknown, field: string, maxBytes: number): string {
  if (typeof value !== "string") throw new InvalidToolArgumentError(`${field} must be text`);
  if (value.includes("\0")) throw new InvalidToolArgumentError(`${field} must not contain a binary null byte`);
  if (Buffer.byteLength(value, "utf8") > maxBytes) {
    throw new InvalidToolArgumentError(`${field} exceeds ${maxBytes} bytes`);
  }
  return value;
}

export function parseOptionalInteger(value: unknown, field: string, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new InvalidToolArgumentError(`${field} must be a whole number from ${min} to ${max}`);
  }
  return value;
}
