import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import {
  createWorkerSupervisor,
  restartDelayMs,
  RESTART_BASE_MS,
  RESTART_MAX_MS,
  SHUTDOWN_ESCALATION_MS,
} from "@/workers/supervisor";

/**
 * WP5 supervisor lifecycle evidence: restart backoff, spawn-failure finalization, and
 * signal draining are pinned with fake child processes and fake timers, so the suite
 * proves restart/drain behavior without real processes or real backoff waits.
 */

class FakeChild extends EventEmitter {
  constructor(pid) {
    super();
    this.pid = pid;
    this.kills = [];
  }
  kill(signal) {
    this.kills.push(signal);
    return true;
  }
}

function harness({ workers, spawnImpl, escalationMs } = {}) {
  const logs = [];
  const timers = [];
  const cleared = [];
  let seq = 0;
  const setTimeoutFake = (fn, ms) => {
    const handle = { id: ++seq, fn, ms, unref() {} };
    timers.push(handle);
    return handle;
  };
  const clearTimeoutFake = (handle) => {
    cleared.push(handle);
  };
  const spawns = [];
  const children = [];
  const spawn =
    spawnImpl ??
    ((execPath, args) => {
      const child = new FakeChild(1000 + children.length);
      children.push(child);
      spawns.push({ execPath, args, child });
      return child;
    });
  const supervisor = createWorkerSupervisor({
    workers: workers ?? [
      { name: "alpha", script: "/abs/alpha.ts", args: ["--watch"] },
      { name: "beta", script: "/abs/beta.ts", args: [] },
    ],
    execPath: "/node",
    execArgv: ["--conditions=react-server"],
    env: {},
    spawn,
    log: (event) => logs.push(event),
    setTimeout: setTimeoutFake,
    clearTimeout: clearTimeoutFake,
    escalationMs: escalationMs ?? 30_000,
  });
  return { supervisor, logs, timers, cleared, spawns, children };
}

const events = (logs, name) => logs.filter((log) => log.event === name);

test("restart backoff doubles from the base delay and caps at the maximum", () => {
  assert.equal(RESTART_BASE_MS, 1_000);
  assert.equal(RESTART_MAX_MS, 30_000);
  assert.equal(SHUTDOWN_ESCALATION_MS, 30_000);
  assert.equal(restartDelayMs(0), 1_000);
  assert.equal(restartDelayMs(1), 2_000);
  assert.equal(restartDelayMs(2), 4_000);
  assert.equal(restartDelayMs(10), 30_000);
});

test("start spawns every worker through the inherited exec argv and tracks them", () => {
  const { supervisor, logs, spawns } = harness();
  supervisor.start();
  assert.equal(spawns.length, 2);
  assert.deepEqual(spawns[0].args, ["--conditions=react-server", "/abs/alpha.ts", "--watch"]);
  assert.deepEqual(spawns[1].args, ["--conditions=react-server", "/abs/beta.ts"]);
  assert.deepEqual([...supervisor.tracked()].sort(), ["alpha", "beta"]);
  assert.deepEqual(events(logs, "workers.start"), [{ event: "workers.start", workers: ["alpha", "beta"] }]);
  assert.deepEqual(events(logs, "workers.child_start").map((log) => log.worker), ["alpha", "beta"]);
});

test("a child exit schedules a restart with backoff, and the timer respawns it", () => {
  const { supervisor, logs, timers, spawns, children } = harness();
  supervisor.start();
  const [alpha] = children;
  alpha.emit("exit", 1, null);
  assert.deepEqual(supervisor.tracked(), ["beta"]);
  assert.equal(supervisor.pendingRestarts(), 1);
  assert.deepEqual(events(logs, "workers.child_restart"), [{ event: "workers.child_restart", worker: "alpha", delayMs: 1_000 }]);

  timers[0].fn();
  assert.equal(supervisor.pendingRestarts(), 0);
  assert.equal(spawns.length, 3);
  assert.ok(supervisor.tracked().includes("alpha"));
  assert.equal(events(logs, "workers.child_start").at(-1).restarts, 1);
});

test("repeat exits keep doubling the restart delay", () => {
  const { supervisor, logs, timers, children } = harness();
  supervisor.start();
  children[0].emit("exit", 1, null);
  timers[0].fn();
  const second = children.at(-1);
  second.emit("exit", 1, null);
  assert.deepEqual(events(logs, "workers.child_restart").map((log) => log.delayMs), [1_000, 2_000]);
});

test("an error naming no pid restarts the worker; a later exit is ignored", () => {
  const logs = [];
  const timers = [];
  const child = new FakeChild(undefined);
  const supervisor = createWorkerSupervisor({
    workers: [{ name: "alpha", script: "/abs/alpha.ts", args: [] }],
    execPath: "/node",
    execArgv: [],
    env: {},
    spawn: () => child,
    log: (event) => logs.push(event),
    setTimeout: (fn, ms) => {
      const handle = { fn, ms, unref() {} };
      timers.push(handle);
      return handle;
    },
    clearTimeout: () => {},
  });
  supervisor.start();
  const failure = new Error("spawn ENOENT");
  failure.code = "ENOENT";
  child.emit("error", failure);
  assert.deepEqual(events(logs, "workers.child_spawn_failed"), [
    { event: "workers.child_spawn_failed", worker: "alpha", error: "Error", code: "ENOENT", restarts: 0 },
  ]);
  assert.equal(supervisor.pendingRestarts(), 1);
  // Exactly-once finalization: a trailing exit must not schedule a second restart.
  child.emit("exit", null, "SIGTERM");
  assert.equal(supervisor.pendingRestarts(), 1);
  assert.equal(events(logs, "workers.child_exit").length, 0);
});

test("an error from a started process is logged but does not finalize the child", () => {
  const { supervisor, logs, children } = harness();
  supervisor.start();
  children[0].emit("error", new Error("kill ESRCH"));
  assert.deepEqual(events(logs, "workers.child_error"), [{ event: "workers.child_error", worker: "alpha", error: "Error" }]);
  assert.ok(supervisor.tracked().includes("alpha"));
  assert.equal(supervisor.pendingRestarts(), 0);
});

test("a synchronous spawn throw is a spawn failure with a scheduled restart", () => {
  const { supervisor, logs } = harness({
    workers: [{ name: "alpha", script: "/abs/alpha.ts", args: [] }],
    spawnImpl: () => {
      throw new Error("no node");
    },
  });
  supervisor.start();
  assert.equal(events(logs, "workers.child_spawn_failed").length, 1);
  assert.equal(supervisor.pendingRestarts(), 1);
  assert.deepEqual(supervisor.tracked(), []);
});

test("shutdown signals children, cancels restarts, escalates to SIGKILL, and drains", async () => {
  const { supervisor, logs, timers, cleared, spawns, children } = harness({ escalationMs: 5_000 });
  supervisor.start();
  const [alpha, beta] = children;
  // Park alpha in a pending restart so shutdown must cancel it.
  alpha.emit("exit", 1, null);
  const restartTimer = timers[0];
  assert.equal(supervisor.pendingRestarts(), 1);

  supervisor.shutdown("SIGTERM");
  assert.deepEqual(beta.kills, ["SIGTERM"]);
  assert.ok(cleared.includes(restartTimer), "pending restart timers must be cancelled on shutdown");
  assert.equal(supervisor.pendingRestarts(), 0);

  // Even if a stale timer fired, no replacement may spawn after shutdown begins.
  restartTimer.fn();
  assert.equal(spawns.length, 2);

  // Escalation: children ignoring SIGTERM are force-killed after the escalation window.
  const escalation = timers.at(-1);
  assert.equal(escalation.ms, 5_000);
  escalation.fn();
  assert.deepEqual(beta.kills, ["SIGTERM", "SIGKILL"]);

  beta.emit("exit", null, "SIGKILL");
  await supervisor.drained;
  assert.deepEqual(supervisor.tracked(), []);
  assert.deepEqual(events(logs, "workers.signal"), [{ event: "workers.signal", signal: "SIGTERM", children: 1 }]);
});

test("shutdown with nothing tracked resolves the drain immediately", async () => {
  const { supervisor } = harness();
  supervisor.shutdown("SIGINT");
  await supervisor.drained;
});
