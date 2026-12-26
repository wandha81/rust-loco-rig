import assert from "node:assert/strict";
import { test } from "node:test";
import { withProcessWriteLock, ProcessLockSaturated, ProcessLockTimeout } from "../../../../src/platform/db/process-lock.ts";

/** N3.1 — bounded write-lock acquisition: deterministic contention, timeout and saturation. */
const tight = { maxWaiters: 1, acquireTimeoutMs: 40 };
const gate = () => {
  let open;
  const promise = new Promise((resolve) => {
    open = resolve;
  });
  return { promise, open };
};

test("uncontended operations run and return their value", async () => {
  assert.equal(await withProcessWriteLock(async () => 42, tight), 42);
});

test("contended operations run one at a time, in arrival order", async () => {
  const order = [];
  const first = gate();
  const a = withProcessWriteLock(async () => {
    order.push("a-start");
    await first.promise;
    order.push("a-end");
  }, { maxWaiters: 4, acquireTimeoutMs: 1_000 });
  const b = withProcessWriteLock(async () => {
    order.push("b");
  }, { maxWaiters: 4, acquireTimeoutMs: 1_000 });
  await new Promise((resolve) => setTimeout(resolve, 5));
  first.open();
  await Promise.all([a, b]);
  assert.deepEqual(order, ["a-start", "a-end", "b"]);
});

test("a waiter that exceeds the acquisition timeout fails with ProcessLockTimeout", async () => {
  const hold = gate();
  const holder = withProcessWriteLock(() => hold.promise, { maxWaiters: 4, acquireTimeoutMs: 1_000 });
  await new Promise((resolve) => setTimeout(resolve, 5));
  await assert.rejects(withProcessWriteLock(async () => "never", tight), ProcessLockTimeout);
  hold.open();
  await holder;
});

test("after a timed-out waiter, later operations still run after the holder (no overlap, no deadlock)", async () => {
  const hold = gate();
  const events = [];
  const holder = withProcessWriteLock(async () => {
    events.push("holder-start");
    await hold.promise;
    events.push("holder-end");
  }, { maxWaiters: 4, acquireTimeoutMs: 1_000 });
  await new Promise((resolve) => setTimeout(resolve, 5));
  await assert.rejects(withProcessWriteLock(async () => events.push("timed-out"), tight), ProcessLockTimeout);
  const later = withProcessWriteLock(async () => events.push("later"), { maxWaiters: 4, acquireTimeoutMs: 1_000 });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(events, ["holder-start"], "nothing may run while the holder is active");
  hold.open();
  await Promise.all([holder, later]);
  assert.deepEqual(events, ["holder-start", "holder-end", "later"]);
});

test("a queue beyond maxWaiters is refused immediately with ProcessLockSaturated", async () => {
  const hold = gate();
  const holder = withProcessWriteLock(() => hold.promise, { maxWaiters: 1, acquireTimeoutMs: 1_000 });
  await new Promise((resolve) => setTimeout(resolve, 5));
  const queued = withProcessWriteLock(async () => "queued", { maxWaiters: 1, acquireTimeoutMs: 1_000 });
  await new Promise((resolve) => setTimeout(resolve, 5));
  await assert.rejects(withProcessWriteLock(async () => "refused", { maxWaiters: 1, acquireTimeoutMs: 1_000 }), ProcessLockSaturated);
  hold.open();
  await holder;
  assert.equal(await queued, "queued");
});

test("a failing operation still releases the lock", async () => {
  await assert.rejects(withProcessWriteLock(async () => { throw new Error("boom"); }, tight), /boom/);
  assert.equal(await withProcessWriteLock(async () => "after", tight), "after");
});
