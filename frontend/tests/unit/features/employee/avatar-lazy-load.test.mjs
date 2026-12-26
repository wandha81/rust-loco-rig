import assert from "node:assert/strict";
import { test } from "node:test";
import { attachPhotorealAvatars } from "../../../../src/features/employee/ui/employee-avatar-glb.ts";

/** A pool that records requests and fails each one, so no GLB or DOM is needed. */
function recordingPool() {
  const urls = [];
  return {
    urls,
    pool: {
      instantiate: async ({ url }) => {
        urls.push(url);
        throw new Error("not loaded in this test");
      },
      dispose() {},
    },
  };
}

const spec = (gender) => ({
  parent: { add() {} },
  fallback: { visible: true },
  gender,
  agent: { isOwner: false, tier: "employee", gender },
  colors: { shirt: "#000", hair: "#000", tie: "#000" },
});

test("nothing is requested until the scheduler runs the start", () => {
  const { pool, urls } = recordingPool();
  let run = null;
  attachPhotorealAvatars(pool, [spec("male"), spec("female")], (fn) => {
    run = fn;
    return () => {};
  });
  assert.equal(urls.length, 0, "no GLB request before the browser is idle");
  assert.equal(typeof run, "function");
});

test("when the start runs, each figure requests its own avatar file", async () => {
  const { pool, urls } = recordingPool();
  let run = null;
  attachPhotorealAvatars(pool, [spec("male"), spec("female")], (fn) => {
    run = fn;
    return () => {};
  });
  run();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(urls, ["/glb/avatar_male.glb", "/glb/avatar_female.glb"]);
});

test("disposing before the start cancels the scheduled request and never calls the pool", async () => {
  const { pool, urls } = recordingPool();
  let cancelled = false;
  let run = null;
  const set = attachPhotorealAvatars(pool, [spec("male")], (fn) => {
    run = fn;
    return () => {
      cancelled = true;
    };
  });
  set.dispose();
  assert.equal(cancelled, true);
  run?.();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(urls, []);
});
