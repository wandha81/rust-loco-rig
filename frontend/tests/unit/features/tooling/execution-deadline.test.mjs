import assert from "node:assert/strict";
import { test } from "node:test";
import { runWithDeadline } from "../../../../src/features/tooling/application/execution-deadline.ts";

/** Fake timers: the test decides when (and whether) the deadline fires. */
function fakeTimers() {
  const pending = new Map();
  let next = 1;
  return {
    pending,
    timers: {
      set(callback, ms) {
        const id = next++;
        pending.set(id, { callback, ms });
        return id;
      },
      clear(id) {
        pending.delete(id);
      },
    },
    fire(id) {
      const entry = pending.get(id);
      pending.delete(id);
      entry.callback();
    },
  };
}

const timeoutError = () => new Error("timed out");

test("a value that settles before the deadline resolves, and the timer is cleared", async () => {
  const t = fakeTimers();
  const value = await runWithDeadline(async () => "ok", { timeoutMs: 50, timers: t.timers, onTimeout: timeoutError });
  assert.equal(value, "ok");
  assert.equal(t.pending.size, 0);
});

test("the deadline aborts the signal and rejects with the timeout error", async () => {
  const t = fakeTimers();
  let signal;
  const run = runWithDeadline(
    (s) => {
      signal = s;
      return new Promise(() => {});
    },
    { timeoutMs: 50, timers: t.timers, onTimeout: timeoutError },
  );
  const [id] = t.pending.keys();
  assert.equal(t.pending.get(id).ms, 50);
  t.fire(id);
  await assert.rejects(run, /timed out/);
  assert.equal(signal.aborted, true);
  assert.equal(t.pending.size, 0);
});

test("a rejection from the execution propagates and still clears the timer", async () => {
  const t = fakeTimers();
  await assert.rejects(
    runWithDeadline(async () => { throw new Error("boom"); }, { timeoutMs: 50, timers: t.timers, onTimeout: timeoutError }),
    /boom/,
  );
  assert.equal(t.pending.size, 0);
});

test("a synchronous throw from the start function propagates and clears the timer", async () => {
  const t = fakeTimers();
  await assert.rejects(
    runWithDeadline(() => { throw new Error("sync"); }, { timeoutMs: 50, timers: t.timers, onTimeout: timeoutError }),
    /sync/,
  );
  assert.equal(t.pending.size, 0);
});

test("the signal is not aborted when the execution finishes in time", async () => {
  const t = fakeTimers();
  let signal;
  await runWithDeadline((s) => { signal = s; return Promise.resolve(1); }, { timeoutMs: 50, timers: t.timers, onTimeout: timeoutError });
  assert.equal(signal.aborted, false);
});
