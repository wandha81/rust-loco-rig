/**
 * N2.1 — per-run OS-level confinement for host CLI execution, expressed as a pure bubblewrap
 * (`bwrap`) argument vector. Nothing here touches the filesystem or spawns a process: the adapter
 * decides *whether* to run, this module only describes *how* the confined view is built.
 *
 * The confined view contains: read-only system library/binary trees, a private /proc, /dev and
 * /tmp, and the toolspace root bound read-write (and nothing else from the host). The network,
 * PID, IPC and UTS namespaces are unshared and the environment is cleared. Lexical argv screening
 * stays in the adapter as defence-in-depth; confinement is this mount view, not string checks.
 */

export interface BwrapRunInput {
  /** Absolute toolspace root; the only host directory bound into the run (read-write). */
  root: string;
  /** Absolute working directory; must be the root or inside it. */
  cwd: string;
  /** Executable name resolved by PATH inside the confined view. */
  command: string;
  args: readonly string[];
  /** Explicit, minimal environment; the view is started with `--clearenv`. */
  env: Readonly<Record<string, string>>;
}

/** Host system trees exposed read-only; each is optional so merged-/usr hosts still work. */
const RO_SYSTEM_PATHS = ["/usr", "/bin", "/lib", "/lib64", "/etc/ld.so.cache"] as const;

function isAbsolutePosix(value: string): boolean {
  return value.startsWith("/") && !value.includes("\0");
}

function insideOrEqual(child: string, parent: string): boolean {
  return child === parent || child.startsWith(parent.endsWith("/") ? parent : `${parent}/`);
}

/**
 * Build the bwrap argv (excluding the `bwrap` executable itself). Throws on any input that could
 * widen the view: a relative or NUL-containing path, a cwd outside the root, or a non-simple env key.
 */
export function bwrapArgv(input: BwrapRunInput): string[] {
  if (!isAbsolutePosix(input.root) || !isAbsolutePosix(input.cwd)) {
    throw new Error("bwrap: root and cwd must be absolute POSIX paths");
  }
  if (!insideOrEqual(input.cwd, input.root)) {
    throw new Error("bwrap: cwd must stay inside the toolspace root");
  }
  if (input.command.length === 0 || input.command.includes("/") || input.command.includes("\0")) {
    throw new Error("bwrap: command must be a bare executable name");
  }

  const argv: string[] = [
    "--die-with-parent",
    "--new-session",
    "--unshare-all",
    "--clearenv",
  ];
  for (const [key, value] of Object.entries(input.env)) {
    if (!/^[A-Z_][A-Z0-9_]*$/.test(key) || value.includes("\0")) {
      throw new Error("bwrap: environment keys must be simple names and values must be NUL-free");
    }
    argv.push("--setenv", key, value);
  }
  for (const path of RO_SYSTEM_PATHS) {
    argv.push("--ro-bind-try", path, path);
  }
  argv.push("--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp");
  // Bound last so a root that lives under /tmp is not hidden by the tmpfs above.
  argv.push("--bind", input.root, input.root, "--chdir", input.cwd);
  argv.push("--", input.command, ...input.args);
  return argv;
}
