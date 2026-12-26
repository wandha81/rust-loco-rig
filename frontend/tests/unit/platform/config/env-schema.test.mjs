import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ENV_SCHEMA } from "../../../../src/platform/config/env-schema.ts";
import { validateEnv } from "../../../../src/platform/config/env-validate.ts";
import { REGISTERED_ENV_NAMES } from "../../../../src/platform/config/env.ts";

const byName = new Map(ENV_SCHEMA.map((spec) => [spec.name, spec]));
const issuesFor = (env) => validateEnv(env);

test("schema is the single source: registry equals schema names, no duplicates", () => {
  const names = ENV_SCHEMA.map((spec) => spec.name);
  assert.equal(new Set(names).size, names.length, "duplicate names in schema");
  assert.deepEqual([...REGISTERED_ENV_NAMES].sort(), [...new Set(names)].sort());
});

test("every flag kind is one of the documented reader semantics", () => {
  // Flags whose names do not end in _ENABLED, each with the reader that justifies it.
  const NAMED_FLAGS = new Set([
    "EMAIL_SMTP_SECURE", // isChannelEnabled("EMAIL_SMTP_SECURE"): 1/true/yes
    "TOOL_HTTP_ALLOW_PRIVATE", // isPrivateHttpOverrideAllowed: === "1" and NODE_ENV !== "production"
  ]);
  for (const spec of ENV_SCHEMA) {
    if (spec.kind === "enum") assert.ok(spec.values?.length, `${spec.name} enum needs values`);
    if (spec.kind.startsWith("flag")) {
      assert.ok(spec.name.endsWith("_ENABLED") || NAMED_FLAGS.has(spec.name), `${spec.name} is a flag but neither ends in _ENABLED nor is a named flag`);
    }
  }
  assert.equal(byName.get("TOOL_CLI_ENABLED").kind, "flag-one");
  assert.equal(byName.get("SDLC_VFS_SCRATCH_ENABLED").kind, "flag-true");
  assert.equal(byName.get("CEO_TOOLS_ENABLED").kind, "flag-ceo");
  assert.equal(byName.get("DISCORD_ENABLED").kind, "flag-channel");
});

test("a flag set to a truthy literal its reader ignores is reported, value not echoed for secrets", () => {
  const found = issuesFor({ TOOL_CLI_ENABLED: "true", SDLC_VFS_ENABLED: "1", DISCORD_ENABLED: "TRUE", GITHUB_TOKEN: "ghp_secretvalue" });
  const codes = Object.fromEntries(found.map((i) => [i.name, i.code]));
  assert.equal(codes.TOOL_CLI_ENABLED, "no-effect");
  assert.equal(codes.SDLC_VFS_ENABLED, "no-effect");
  assert.equal(codes.DISCORD_ENABLED, "no-effect");
  assert.equal(codes.GITHUB_TOKEN, undefined);
  assert.ok(!JSON.stringify(found).includes("ghp_secretvalue"));
});

test("accepted literals and off values produce no finding", () => {
  assert.deepEqual(issuesFor({ TOOL_CLI_ENABLED: "1", SDLC_VFS_ENABLED: "true", DISCORD_ENABLED: "yes", TOOL_CLI_ISOLATION: "bwrap" }), []);
  assert.deepEqual(issuesFor({ TOOL_CLI_ENABLED: "0", SDLC_VFS_ENABLED: "false", CEO_TOOLS_ENABLED: "false" }), []);
});

test("integers, URLs, URIs and enums are checked; empty means unset", () => {
  const found = issuesFor({ EMAIL_SMTP_PORT: "25x", APP_URL: "ftp://x", DATABASE_URL: "file:./local.db", TOOL_CLI_ISOLATION: "BWRAP", RASQ_TIMEOUT_MS: "" });
  const codes = Object.fromEntries(found.map((i) => [i.name, i.code]));
  assert.equal(codes.EMAIL_SMTP_PORT, "not-integer");
  assert.equal(codes.APP_URL, "not-url");
  assert.equal(codes.TOOL_CLI_ISOLATION, "not-in-enum");
  assert.equal(codes.DATABASE_URL, undefined);
  assert.equal(codes.RASQ_TIMEOUT_MS, undefined);
});

test("unknown owned names are reported with the nearest schema name; foreign names are ignored", () => {
  const found = issuesFor({ TOOL_CLI_ENBALED: "1", PATH: "/usr/bin", SOMETHING_ELSE: "x" });
  const typo = found.find((i) => i.name === "TOOL_CLI_ENBALED");
  assert.equal(typo?.code, "unknown-name");
  assert.match(typo.message, /did you mean TOOL_CLI_ENABLED/);
  assert.ok(!found.some((i) => i.name === "PATH" || i.name === "SOMETHING_ELSE"));
});

test(".env.example documents every schema name except framework variables, and nothing undocumented", () => {
  const example = readFileSync(new URL("../../../../.env.example", import.meta.url), "utf8");
  const documented = new Set([...example.matchAll(/^#?\s*([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]));
  const framework = new Set(["PATH", "NODE_ENV", "NEXT_RUNTIME", "DOTENV_CONFIG_QUIET", "VERCEL_URL"]);
  const missing = ENV_SCHEMA.filter((spec) => !framework.has(spec.name) && !documented.has(spec.name)).map((s) => s.name);
  assert.deepEqual(missing, [], `undocumented in .env.example: ${missing.join(", ")}`);
  const unknown = [...documented].filter((name) => !byName.has(name));
  assert.deepEqual(unknown, [], `documented in .env.example but not in the schema: ${unknown.join(", ")}`);
});
