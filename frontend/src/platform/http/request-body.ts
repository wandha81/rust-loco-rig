export class RequestBodyTooLarge extends Error {
  constructor() {
    super("payload too large");
    this.name = "RequestBodyTooLarge";
  }
}

/**
 * Read a request as exact UTF-8 text with a hard byte bound. Unlike checking Content-Length and
 * then calling `request.text()`, this also bounds chunked bodies and cancels the stream as soon
 * as the limit is crossed. Signature verification therefore always sees the same bounded bytes.
 */
export async function readBoundedRequestText(request: Request, maxBytes: number): Promise<string> {
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    if (!/^\d+$/.test(declared)) throw new RequestBodyTooLarge();
    if (Number(declared) > maxBytes) throw new RequestBodyTooLarge();
  }
  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new RequestBodyTooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), total);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("invalid utf8");
  }
}
