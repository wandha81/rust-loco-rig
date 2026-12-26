import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/** N5.5 — each Python suite's invocation is documented where a developer looks (root README command table). */
const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");

test("the sidecar Python suite is documented in the root README", () => {
  assert.match(readme, /cd sidecar && PYTHONPATH=\. python -m pytest tests/);
});

test("the sandbox-worker Python suite is documented in the root README", () => {
  assert.match(readme, /cd sandbox-worker && python -m pytest tests/);
});
