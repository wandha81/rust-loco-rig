/**
 * Execution deadline (N4.1 slice 7): runs one tool execution under a time limit and an abort
 * signal. When the limit passes, the signal is aborted and the wait fails with the error from
 * `onTimeout`. The timer is always cleared once the execution settles. Timers are injected, so the
 * behaviour is testable without wall-clock time and this module reads no ambient global.
 */
export interface DeadlineTimers {
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface DeadlineInput {
  timeoutMs: number;
  timers: DeadlineTimers;
  onTimeout: () => unknown;
}

export async function runWithDeadline<T>(start: (signal: AbortSignal) => Promise<T>, input: DeadlineInput): Promise<T> {
  const controller = new AbortController();
  let handle: unknown;
  let armed = false;
  const timeout = new Promise<never>((_resolve, reject) => {
    handle = input.timers.set(() => {
      controller.abort();
      reject(input.onTimeout());
    }, input.timeoutMs);
    armed = true;
  });
  try {
    const execution = start(controller.signal);
    return await Promise.race([execution, timeout]);
  } finally {
    if (armed) input.timers.clear(handle);
  }
}
