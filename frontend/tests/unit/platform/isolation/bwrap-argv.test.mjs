import assert from "node:assert/strict";
import { test } from "node:test";
import { bwrapArgv } from "../../../../src/platform/isolation/bwrap-argv.ts";

/** N2.1 — the pure confined-view description. Runtime escape tests live in the integration suite. */
const base = {
  root: "/srv/toolspace",
  cwd: "/srv/toolspace/project",
  command: "git",
  args: ["status", "--short"],
  env: { PATH: "/usr/bin:/bin", LANG: "C.UTF-8", HOME: "/srv/toolspace" },
};

test("the view is unshared (network, pid, ipc, uts, user) and environment-cleared", () => {
  const argv = bwrapArgv(base);
  for (const flag of ["--unshare-all", "--clearenv", "--die-with-parent", "--new-session"]) {
    assert.ok(argv.includes(flag), `${flag} must be present`);
  }
});

test("only the toolspace root is bound read-write from the host", () => {
  const argv = bwrapArgv(base);
  const binds = argv.flatMap((value, index) => (value === "--bind" ? [[argv[index + 1], argv[index + 2]]] : []));
  assert.deepEqual(binds, [["/srv/toolspace", "/srv/toolspace"]]);
});

test("no whole-host read-only mount and no host home/etc exposure", () => {
  const argv = bwrapArgv(base);
  assert.equal(argv.includes("/"), false, "the root filesystem must not be bound");
  const roBinds = argv.flatMap((value, index) => (value === "--ro-bind-try" ? [argv[index + 1]] : []));
  assert.deepEqual(roBinds, ["/usr", "/bin", "/lib", "/lib64", "/etc/ld.so.cache"]);
  assert.equal(roBinds.some((path) => path === "/etc" || path === "/home" || path === "/root"), false);
});

test("the command runs after an explicit separator, with its args untouched", () => {
  const argv = bwrapArgv(base);
  const separator = argv.indexOf("--");
  assert.ok(separator > 0);
  assert.deepEqual(argv.slice(separator + 1), ["git", "status", "--short"]);
  assert.equal(argv[argv.indexOf("--chdir") + 1], "/srv/toolspace/project");
});

test("refuses a cwd outside the root, relative paths, path-like commands and unsafe env", () => {
  assert.throws(() => bwrapArgv({ ...base, cwd: "/srv/other" }), /inside the toolspace/);
  assert.throws(() => bwrapArgv({ ...base, cwd: "/srv/toolspace-evil" }), /inside the toolspace/);
  assert.throws(() => bwrapArgv({ ...base, root: "relative/root" }), /absolute/);
  assert.throws(() => bwrapArgv({ ...base, command: "/bin/sh" }), /bare executable/);
  assert.throws(() => bwrapArgv({ ...base, command: "" }), /bare executable/);
  assert.throws(() => bwrapArgv({ ...base, env: { "bad key": "x" } }), /simple names/);
  assert.throws(() => bwrapArgv({ ...base, env: { PATH: "a\0b" } }), /NUL-free/);
});
