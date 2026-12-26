import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/**
 * N3.4 — typed env boundary. Files listed in MIGRATED read configuration only through owned
 * `platform/config` leaves, never `process.env` directly. The list only grows (ratchet).
 */
const MIGRATED = [
  "src/ai/tools/policy.ts",
  "src/ai/tools/adapters/files/operations.ts",
  "src/features/tooling/infrastructure/database-access.ts",
  "src/features/tooling/infrastructure/orchestrator-approvals.ts",
  "src/features/tooling/infrastructure/orchestrator.ts",
  "src/features/tooling/infrastructure/rimora-access.ts",
  "src/features/approvals/infrastructure/token.ts",
  "src/features/tooling/infrastructure/mcp-auth.ts",
  "src/features/tooling/infrastructure/mcp-http.ts",
  "src/features/notifications/infrastructure/channels/base.ts",
];

for (const file of MIGRATED) {
  test(`${file} reads configuration only through platform/config`, () => {
    const source = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /process\.env/);
    assert.match(source, /@\/platform\/config\//);
  });
}

/**
 * Repo-wide ratchet for the tool-harness switches: no file under `src` outside `platform/config`
 * may read a TOOL_*_ENABLED or TOOL_HARNESS_ENABLED flag from `process.env`.
 */
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mjs|js)$/.test(name)) out.push(p);
  }
  return out;
}
test("no TOOL_*_ENABLED flag is read from process.env outside platform/config", () => {
  const root = new URL("../../src/", import.meta.url).pathname;
  const offenders = walk(root)
    .filter((p) => !relative(root, p).startsWith("platform/config/"))
    .filter((p) => /process\.env\.(TOOL_[A-Z_]*_ENABLED|TOOL_HARNESS_ENABLED)\b/.test(readFileSync(p, "utf8")))
    .map((p) => relative(root, p));
  assert.deepEqual(offenders, []);
});

/**
 * Repo-wide ratchet for the mechanical env patterns. Domain files are excluded on purpose: the
 * (historical: domain/ was excluded before CR §11 injection; it is now covered by the broad ratchet below)
 * (tracked as open in the CR).
 */
test("no raw trim-or-empty or literal-equality env read outside platform/config", () => {
  const root = new URL("../../src/", import.meta.url).pathname;
  const offenders = walk(root)
    .map((p) => relative(root, p))
    .filter((r) => !r.startsWith("platform/config/"))
    .filter((r) => {
      const text = readFileSync(join(root, r), "utf8");
      return /\(process\.env\.[A-Z_0-9]+ \?\? ""\)\.trim\(\)/.test(text)
        || /(?<!typeof )process\.env\.[A-Z_0-9]+ === "/.test(text);
    });
  assert.deepEqual(offenders, []);
});

/**
 * N3.4 ratchet (broad): outside `platform/config`, configuration is read through `envValue`/`envTrimmed`/
 * `envIsLiteral`. `domain/` and `shared/` receive values by injection from the application layer (CR §11).
 * Exempt on purpose: `NEXT_PUBLIC_*` (Next.js inlines these only as literal `process.env.X` reads),
 * assignments (`process.env.X ??= ...`), whole-object passing (`env = process.env`), and the
 * Next.js-owned `instrumentation.ts`.
 */
test("no raw process.env.NAME / process.env[key] read outside the owned env boundary", () => {
  const root = new URL("../../src/", import.meta.url).pathname;
  const EXEMPT_FILES = new Set(["instrumentation.ts"]);
  const RAW = /process\.env\.(?!NEXT_PUBLIC_)[A-Z_0-9]+(?![A-Za-z_0-9])(?!\s*(\?\?=|\|\|=|&&=|=(?!=)))|process\.env\[/;
  const offenders = walk(root)
    .map((p) => relative(root, p))
    .filter((r) => !r.startsWith("platform/config/"))
    .filter((r) => !EXEMPT_FILES.has(r))
    .filter((r) => RAW.test(readFileSync(join(root, r), "utf8")));
  assert.deepEqual(offenders, []);
});

/** N3.4 registry ratchet: every literal name read through the owned boundary is registered in env.ts. */
import { REGISTERED_ENV_NAMES } from "../../src/platform/config/env.ts";
test("every literal env name read through the boundary is in REGISTERED_ENV_NAMES", () => {
  const root = new URL("../../src/", import.meta.url).pathname;
  const unregistered = new Set();
  for (const p of walk(root)) {
    const text = readFileSync(p, "utf8");
    for (const m of text.matchAll(/(?:envValue|envTrimmed|envIsLiteral)\("([A-Z_0-9]+)"/g)) {
      if (!REGISTERED_ENV_NAMES.has(m[1])) unregistered.add(`${relative(root, p)}: ${m[1]}`);
    }
  }
  assert.deepEqual([...unregistered], []);
});
