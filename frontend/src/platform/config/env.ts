import { ENV_SCHEMA } from "./env-schema";

/**
 * Typed environment accessors (N3.4). Feature code reads configuration through these helpers
 * instead of raw `process.env` comparisons. Semantics are exactly those of the expressions they
 * replace, and both are read per call so runtime changes stay observable.
 */

/** The variable's value with surrounding whitespace removed, or `""` when unset. Same as `(process.env[name] ?? "").trim()`. */
export function envTrimmed(name: string): string {
  return (process.env[name] ?? "").trim();
}

/** True only when the variable is exactly `literal` (case-sensitive, no trimming). Same as `process.env[name] === literal`. */
export function envIsLiteral(name: string, literal: string): boolean {
  return process.env[name] === literal;
}

/** The raw value of a variable, or `undefined` when unset. Exactly `process.env[name]`. */
export function envValue(name: string): string | undefined {
  return process.env[name];
}

/**
 * Every environment variable name the application reads through the owned boundary (N3.4). Derived
 * from the typed schema in `env-schema.ts`, which is the single source of truth. Add a name there in
 * the same change that introduces a new read. Dynamic keys (`envValue(variable)`) are out of scope.
 */
export const REGISTERED_ENV_NAMES: ReadonlySet<string> = new Set(ENV_SCHEMA.map((spec) => spec.name));

/** A read-only view of the environment that domain and shared code receives by parameter. */
export type EnvSnapshot = Readonly<Record<string, string | undefined>>;

/**
 * The live process environment, handed to domain/shared functions by application and
 * infrastructure callers (N3.4 injection). Reads happen at call time, as before.
 */
export function envSnapshot(): EnvSnapshot {
  return process.env;
}
