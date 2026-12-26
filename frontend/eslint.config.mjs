import { defineConfig, globalIgnores } from "eslint/config";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import { fileLines, routeFunctionLines } from "./scripts/architecture/legacy-sizes.mjs";

const persistence = ["@/db", "@/db/**", "@/platform/db", "@/platform/db/**", "drizzle-orm", "drizzle-orm/**", "@libsql/**"];
const business = ["src/shared/**/*.{ts,tsx}", "src/features/*/{domain,application}/**/*.{ts,tsx}"];
const legacy = (limits, rule) => Object.entries(limits).map(([file, max]) => ({
  // Next's [param] is a literal path component, not a glob character class.
  files: [file.replaceAll("[", "\\[").replaceAll("]", "\\]")],
  rules: { [rule]: ["error", max] },
}));

export default defineConfig([
  ...nextCoreWebVitals,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
  { files: ["src/**/*.{ts,tsx}"], rules: { "max-lines": ["error", 400] } },
  { files: ["src/platform/db/schema/**/*.ts"], rules: { "max-lines": ["error", 250] } },
  {
    files: ["src/features/*/server/**/*.{ts,tsx}", "src/app/**/route.ts"],
    rules: { "max-lines-per-function": ["error", 80] },
  },
  {
    files: ["src/components/**/*.{ts,tsx}", "src/features/*/ui/**/*.{ts,tsx}"],
    rules: {
      "max-lines": ["error", 300],
      "no-restricted-imports": ["error", { patterns: [{
        group: [...persistence, "**/infrastructure", "**/infrastructure/**"],
        message: "UI must use an action or a page projection, not persistence.",
      }] }],
    },
  },
  {
    files: business,
    rules: {
      "no-restricted-imports": ["error", { patterns: [{
        group: [...persistence, "next", "next/**", "react", "react/**", "react-dom", "react-dom/**", "server-only", "node:*", "**/infrastructure/**"],
        message: "Keep business logic independent of runtime adapters. Inject a port.",
      }] }],
      "no-restricted-globals": ["error", "fetch"],
      "no-restricted-properties": ["error", { object: "globalThis", property: "fetch" }],
    },
  },
  ...legacy(fileLines, "max-lines"),
  ...legacy(routeFunctionLines, "max-lines-per-function"),
]);
