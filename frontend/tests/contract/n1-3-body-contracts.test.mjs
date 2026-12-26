import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/** N1.3 — both body-taking routes read through the bounded reader and refuse non-object bodies. */
const read = (relative) => readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");

test("employee presence POST reads its body through the streamed bounded reader", () => {
  const route = read("src/app/api/employee/presence/route.ts");
  assert.match(route, /readBoundedRequestText\(req, MAX_BODY_BYTES\)/);
  assert.doesNotMatch(route, /req\.json\(\)/, "presence must not bypass the bounded reader with req.json()");
  assert.doesNotMatch(route, /content-length/i, "presence must not trust Content-Length alone");
});

test("tools POST refuses top-level non-object bodies before touching their fields", () => {
  const route = read("src/app/api/tools/route.ts");
  assert.match(route, /parseDirectRunBody\(parsed\)/);
  assert.ok(
    route.indexOf("parseDirectRunBody(parsed)") < route.indexOf("body.agentId") ||
      route.indexOf("parseDirectRunBody(parsed)") < route.indexOf("Number(body.agentId)"),
    "the shape guard must run before any field access",
  );
});
