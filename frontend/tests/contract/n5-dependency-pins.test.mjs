import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/**
 * N5.2 — pin policy: a prerelease (release-candidate) dependency is pinned exactly, never by a
 * caret or tilde range, so a fresh install cannot move it. Stable releases keep their ranges.
 */
const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));

test("prerelease dependencies are pinned exactly (no ^ or ~ range)", () => {
  const offenders = [];
  for (const section of ["dependencies", "devDependencies"]) {
    for (const [name, spec] of Object.entries(pkg[section] ?? {})) {
      if (/-/.test(spec) && /^[\^~]/.test(spec)) offenders.push(`${section}.${name}=${spec}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("the Drizzle release candidates are pinned to the version the lockfile resolves", () => {
  const lock = JSON.parse(readFileSync(new URL("../../package-lock.json", import.meta.url), "utf8"));
  for (const name of ["drizzle-orm", "drizzle-kit"]) {
    const spec = pkg.dependencies?.[name] ?? pkg.devDependencies?.[name];
    assert.equal(spec, lock.packages[`node_modules/${name}`].version, name);
  }
});
