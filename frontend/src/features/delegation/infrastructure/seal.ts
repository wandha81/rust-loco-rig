import { createHash } from "node:crypto";

/**
 * Seal hashing (infrastructure: the domain layer is node-free by lint contract).
 * Kept byte-identical to the domain spec: canonical sorted-JSON SHA-256.
 */

/** Seal hash over gate outcome + artifact hash + locked suite hash (sorted canonical JSON). */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function computeSealHash(input: {
  gateId: string;
  artifactHash: string;
  testSuiteSha256?: string | null;
  decision: string;
}): string {
  return createHash("sha256").update(canonical(input), "utf8").digest("hex");
}

/** Tamper guard: recompute a suite's hash and compare to the locked seal (constant shape). */
export function verifyTestSuiteHash(suiteText: string, expectedSha256: string | null | undefined): boolean {
  if (!expectedSha256 || !/^[a-f0-9]{64}$/.test(expectedSha256)) return false;
  return createHash("sha256").update(suiteText, "utf8").digest("hex") === expectedSha256;
}

