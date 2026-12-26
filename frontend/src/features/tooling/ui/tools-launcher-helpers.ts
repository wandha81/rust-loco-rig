import type { DirectToolDTO } from "../domain/direct-contract";

/**
 * Shared leaves for the tools launcher: the run status union and the
 * bounded run-result shape. Extracted verbatim (slice 4aw).
 */
export type Status = "idle" | "loading" | "error";

export interface RunResult {
  tool: { name: string; version: number; status: string; requestId?: string; error?: string };
  answer: string;
  source: "model" | "local";
  sourceLabel: string;
  notice: string | null;
  result: { text: string; truncated: boolean } | null;
}

export const RISK_TONE: Record<DirectToolDTO["risk"], "mint" | "sun" | "clay"> = {
  read: "mint",
  write: "sun",
  destructive: "clay",
};
