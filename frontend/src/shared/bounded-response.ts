/**
 * Streamed response-body reader with a cumulative byte bound and an
 * optional abort deadline that stays live through EOF.
 *
 * Outbound clients historically called `response.text()` and truncated
 * afterwards, so a hostile or broken upstream could buffer unbounded
 * memory before any limit applied. This reader counts bytes as chunks
 * arrive: in `throw` mode it cancels the stream and raises
 * {@link BoundedResponseTooLargeError}; in `truncate` mode it cancels at
 * the crossing chunk and returns the bounded prefix. An abort signal
 * races every read, so a deadline expiring mid-body rejects with the
 * signal's reason instead of waiting for a producer that never finishes.
 */

export class BoundedResponseTooLargeError extends Error {
  readonly maxBytes: number;
  readonly totalBytes: number;
  readonly text: string;

  constructor(maxBytes: number, totalBytes: number, text: string) {
    super(`Response body exceeded the ${maxBytes.toLocaleString("en-US")} byte limit.`);
    this.name = "BoundedResponseTooLargeError";
    this.maxBytes = maxBytes;
    this.totalBytes = totalBytes;
    this.text = text;
  }
}

/** Minimal reader shape shared by web and Undici response bodies. */
export interface BoundedResponseReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  cancel(reason?: unknown): Promise<void>;
  releaseLock(): void;
}

export interface BoundedResponseBodyLike {
  getReader(): BoundedResponseReader;
}

export interface BoundedResponseLike {
  body?: BoundedResponseBodyLike | null;
  text(): Promise<string>;
}

export interface ReadBoundedResponseOptions {
  maxBytes: number;
  /** `throw` rejects past the cap; `truncate` returns the bounded prefix. */
  mode?: "throw" | "truncate";
  /** Raced against every read; rejection carries the signal's reason. */
  signal?: AbortSignal;
}

export interface BoundedResponseResult {
  bytes: Uint8Array;
  text: string;
  /** True when the producer exceeded `maxBytes` and the stream was cancelled early. */
  truncated: boolean;
  /** Cumulative producer bytes observed (includes the crossing chunk). */
  totalBytes: number;
}

function raceAbort<T>(signal: AbortSignal, promise: Promise<T>): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => { signal.removeEventListener("abort", onAbort); resolve(value); },
      (error) => { signal.removeEventListener("abort", onAbort); reject(error); },
    );
  });
}

function concatBytes(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Read a response body to EOF under a cumulative byte cap. Declared
 * `Content-Length` is never trusted: the count is over bytes actually
 * streamed, so missing-length and chunked bodies are bounded the same way.
 */
export async function readBoundedResponse(
  response: BoundedResponseLike,
  options: ReadBoundedResponseOptions,
): Promise<BoundedResponseResult> {
  const { maxBytes, mode = "throw", signal } = options;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError("maxBytes must be a non-negative safe integer.");
  }
  if (signal?.aborted) throw signal.reason;

  const finish = (bytes: Uint8Array, truncated: boolean, totalBytes: number): BoundedResponseResult => {
    const text = new TextDecoder("utf-8").decode(bytes);
    if (truncated && mode === "throw") {
      throw new BoundedResponseTooLargeError(maxBytes, totalBytes, text);
    }
    return { bytes, text, truncated, totalBytes };
  };

  // Body-less responses (HEAD, 204, minimal fakes) fall back to text();
  // the cap is then applied to the decoded bytes. Real fetch bodies
  // always stream below.
  if (!response.body) {
    const text = signal ? await raceAbort(signal, response.text()) : await response.text();
    const bytes = new TextEncoder().encode(text);
    if (bytes.byteLength <= maxBytes) return finish(bytes, false, bytes.byteLength);
    return finish(bytes.subarray(0, maxBytes), true, bytes.byteLength);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let keptBytes = 0;
  let totalBytes = 0;
  let truncated = false;
  try {
    for (;;) {
      const { done, value } = signal ? await raceAbort(signal, reader.read()) : await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        truncated = true;
        const keep = value.byteLength - (totalBytes - maxBytes);
        if (keep > 0) {
          chunks.push(value.subarray(0, keep));
          keptBytes += keep;
        }
        await reader.cancel().catch(() => undefined);
        break;
      }
      chunks.push(value);
      keptBytes += value.byteLength;
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    try { reader.releaseLock(); } catch { /* stream already settled */ }
  }
  return finish(concatBytes(chunks, keptBytes), truncated, totalBytes);
}

/** Convenience for callers that only need the bounded text. */
export async function readBoundedResponseText(
  response: BoundedResponseLike,
  options: ReadBoundedResponseOptions,
): Promise<BoundedResponseResult> {
  return readBoundedResponse(response, options);
}
