import "server-only";

/**
 * Serialize same-client write transactions; cross-process atomicity still comes from SQLite.
 *
 * N3.1 — acquisition is bounded: at most `maxWaiters` operations may queue behind the holder, and
 * a queued operation that waits longer than `acquireTimeoutMs` fails with `ProcessLockTimeout`
 * instead of hanging the request. A timed-out waiter keeps its place in order (the next operation
 * still waits for the operation ahead of it), so a timeout can never let writes overlap.
 */

export class ProcessLockSaturated extends Error {
  constructor() {
    super("write queue is saturated");
    this.name = "ProcessLockSaturated";
  }
}

export class ProcessLockTimeout extends Error {
  constructor() {
    super("timed out waiting for the write lock");
    this.name = "ProcessLockTimeout";
  }
}

export interface ProcessLockOptions {
  maxWaiters: number;
  acquireTimeoutMs: number;
}

export const DEFAULT_PROCESS_LOCK: ProcessLockOptions = { maxWaiters: 64, acquireTimeoutMs: 5_000 };

let tail: Promise<void> = Promise.resolve();
let waiting = 0;

export async function withProcessWriteLock<T>(
  operation: () => Promise<T>,
  options: ProcessLockOptions = DEFAULT_PROCESS_LOCK,
): Promise<T> {
  if (waiting >= options.maxWaiters) throw new ProcessLockSaturated();

  const previous = tail;
  let release!: () => void;
  const slot = new Promise<void>((resolve) => {
    release = resolve;
  });
  // Operations after this one wait for our slot, which only opens after everything ahead of us.
  tail = previous.then(() => slot, () => slot);

  waiting += 1;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), options.acquireTimeoutMs);
  });
  const acquired = previous.then((): true => true, (): true => true);
  const got = await Promise.race([acquired, timedOut]);
  clearTimeout(timer);
  waiting -= 1;

  if (!got) {
    // Keep our place: the slot opens only once the operation ahead of us has finished.
    void previous.then(release, release);
    throw new ProcessLockTimeout();
  }
  try {
    return await operation();
  } finally {
    release();
  }
}
