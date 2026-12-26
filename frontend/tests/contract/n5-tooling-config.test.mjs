import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

/** N5 — Node version pin and editor policy exist and agree with package.json engines. */
const root = (relative) => new URL(`../../${relative}`, import.meta.url);

test(".nvmrc pins the Node major that package.json engines requires", () => {
  assert.ok(existsSync(root(".nvmrc")), ".nvmrc must exist");
  const pinned = readFileSync(root(".nvmrc"), "utf8").trim();
  assert.match(pinned, /^\d+$/, ".nvmrc must hold a bare major version");
  const pkg = JSON.parse(readFileSync(root("package.json"), "utf8"));
  const floor = Number(/\d+/.exec(pkg.engines.node)[0]);
  assert.ok(Number(pinned) >= floor, `.nvmrc (${pinned}) must satisfy engines.node (${pkg.engines.node})`);
});

test(".editorconfig sets UTF-8, LF and a final newline for all files", () => {
  assert.ok(existsSync(root(".editorconfig")), ".editorconfig must exist");
  const config = readFileSync(root(".editorconfig"), "utf8");
  assert.match(config, /root\s*=\s*true/);
  assert.match(config, /\[\*\][\s\S]*charset\s*=\s*utf-8/);
  assert.match(config, /\[\*\][\s\S]*end_of_line\s*=\s*lf/);
  assert.match(config, /\[\*\][\s\S]*insert_final_newline\s*=\s*true/);
});
