import "server-only";

const MAX_BUSY_RETRIES = 7;

function isRetryableBusy(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    const candidate = current as { code?: unknown; message?: unknown; cause?: unknown };
    if (candidate.code === "SQLITE_BUSY" || candidate.code === "SQLITE_LOCKED") return true;
    if (typeof candidate.message === "string" && /SQLITE_BUSY|SQLITE_LOCKED|database is locked/i.test(candidate.message)) return true;
    current = candidate.cause;
  }
  return false;
}

/** Retry only bounded local SQLite lock contention; callers must provide an idempotent operation. */
export async function withSqliteBusyRetry<T>(operation: () => Promise<T>): Promise<T> {
  for (let retry = 0; ; retry++) {
    try {
      return await operation();
    } catch (error) {
      if (!isRetryableBusy(error) || retry >= MAX_BUSY_RETRIES) throw error;
      // A short exponential backoff gives concurrent checkpoint/audit writes time to commit.
      await new Promise<void>((resolve) => setTimeout(resolve, Math.min(10 * (2 ** retry), 320)));
    }
  }
}
