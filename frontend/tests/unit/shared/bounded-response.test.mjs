import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BoundedResponseTooLargeError,
  readBoundedResponse,
} from "@/shared/bounded-response";

/**
 * WP3 slice 3n streamed-body evidence: outbound response readers must
 * enforce cumulative byte caps as chunks arrive (chunked and
 * missing-length bodies alike) and keep an abort deadline live through
 * EOF instead of buffering first and truncating later.
 */

const encoder = new TextEncoder();

function chunkedResponse(chunks, { hangAfter = false } = {}) {
  let index = 0;
  let cancelled = false;
  const body = new ReadableStream({
    pull(controller) {
      if (index < chunks.length) {
        const chunk = chunks[index++];
        controller.enqueue(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
      } else if (hangAfter) {
        return new Promise(() => {});
      } else {
        controller.close();
      }
    },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 });
  return {
    response: { body, text: async () => "" },
    state: () => ({ cancelled, pulled: index }),
  };
}

test("chunked bodies decode across split multi-byte characters", async () => {
  const bytes = encoder.encode("héllo→ok");
  const { response } = chunkedResponse([bytes.subarray(0, 2), bytes.subarray(2, 7), bytes.subarray(7)]);
  const result = await readBoundedResponse(response, { maxBytes: 1024 });
  assert.equal(result.text, "héllo→ok");
  assert.equal(result.truncated, false);
  assert.equal(result.totalBytes, bytes.byteLength);
});

test("throw mode cancels at the crossing chunk and carries the bounded prefix", async () => {
  const { response, state } = chunkedResponse(["12345", "67890", "extra", "never-read"]);
  await assert.rejects(
    () => readBoundedResponse(response, { maxBytes: 10 }),
    (error) => error instanceof BoundedResponseTooLargeError
      && error.maxBytes === 10
      && error.totalBytes === 15
      && error.text === "1234567890",
  );
  assert.equal(state().cancelled, true);
  assert.equal(state().pulled, 3);
});

test("truncate mode returns the prefix and cancels before EOF", async () => {
  const { response, state } = chunkedResponse(["12345", "67890", "extra", "never-read"]);
  const result = await readBoundedResponse(response, { maxBytes: 10, mode: "truncate" });
  assert.equal(result.text, "1234567890");
  assert.equal(result.truncated, true);
  assert.equal(result.totalBytes, 15);
  assert.equal(state().cancelled, true);
  assert.equal(state().pulled, 3);
});

test("an abort during a slow body rejects with the signal reason and cancels", async () => {
  const { response, state } = chunkedResponse(["first"], { hangAfter: true });
  const controller = new AbortController();
  const promise = readBoundedResponse(response, { maxBytes: 1024, signal: controller.signal });
  const rejection = assert.rejects(promise, (error) => error === controller.signal.reason);
  await new Promise((resolve) => setTimeout(resolve, 10));
  controller.abort();
  await rejection;
  assert.equal(state().cancelled, true);
});

test("an already-aborted signal rejects before any byte is pulled", async () => {
  const { response, state } = chunkedResponse(["first"]);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    () => readBoundedResponse(response, { maxBytes: 1024, signal: controller.signal }),
    (error) => error === controller.signal.reason,
  );
  assert.equal(state().pulled, 0);
});

test("body-less responses fall back to text() under the same cap", async () => {
  const response = { body: null, text: async () => "abcdefghij" };
  const result = await readBoundedResponse(response, { maxBytes: 4, mode: "truncate" });
  assert.equal(result.text, "abcd");
  assert.equal(result.truncated, true);
  assert.equal(result.totalBytes, 10);
});
