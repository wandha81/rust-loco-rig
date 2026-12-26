import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/** N2.2 — both execution paths map failed outcomes to non-success responses. */
const read = (relative) => readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");

test("the legacy email execute route maps a failed job to a non-success response", () => {
  const route = read("src/app/api/notify/email/route.ts");
  assert.match(route, /result\.kind === "failed"/);
  assert.match(route, /error: "execution_failed"/);
  assert.match(route, /status: 502/);
});

test("the sandbox runs route derives its response from sandboxRunOutcome, never a bare ok: true on failure", () => {
  const route = read("src/app/api/sandbox-exec/runs/route.ts");
  assert.match(route, /sandboxRunOutcome\(result\.status\)/);
  assert.match(route, /if \(!outcome\.ok\)/);
});

test("the use case never reports a failed execution as applied", () => {
  const useCase = read("src/features/approvals/application/execute.ts");
  const catchBlock = useCase.slice(useCase.indexOf("} catch (error) {"));
  assert.match(catchBlock, /kind: "failed"/);
  assert.doesNotMatch(catchBlock, /kind: "applied"/);
});
