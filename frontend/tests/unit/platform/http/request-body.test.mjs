import assert from "node:assert/strict";
import { test } from "node:test";
import { readBoundedRequestText, RequestBodyTooLarge } from "../../../../src/platform/http/request-body.ts";

/** N1.3 — bounded body reader: split chunks, chunked bodies without Content-Length, hard cap. */
function chunkedRequest(chunks, headers = {}) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Request("https://rimora.test/api", { method: "POST", body: stream, duplex: "half", headers });
}

test("a body split across chunks is reassembled exactly", async () => {
  const text = await readBoundedRequestText(chunkedRequest(['{"agentId"', ":7,", '"toolName":"x"}']), 1_000);
  assert.equal(text, '{"agentId":7,"toolName":"x"}');
});

test("a chunked body without Content-Length is refused once it crosses the cap", async () => {
  const request = chunkedRequest(["aaaa", "bbbb", "cccc"]);
  await assert.rejects(readBoundedRequestText(request, 10), RequestBodyTooLarge);
});

test("a declared Content-Length above the cap is refused before reading", async () => {
  await assert.rejects(
    readBoundedRequestText(chunkedRequest(["{}"], { "content-length": "99999" }), 100),
    RequestBodyTooLarge,
  );
});

test("a malformed Content-Length is refused", async () => {
  await assert.rejects(
    readBoundedRequestText(chunkedRequest(["{}"], { "content-length": "12abc" }), 100),
    RequestBodyTooLarge,
  );
});

test("invalid UTF-8 is rejected rather than decoded lossily", async () => {
  const request = new Request("https://rimora.test/api", {
    method: "POST",
    body: new Uint8Array([0x7b, 0xff, 0x7d]),
  });
  await assert.rejects(readBoundedRequestText(request, 100), /invalid utf8/);
});

test("an empty body reads as an empty string", async () => {
  const text = await readBoundedRequestText(new Request("https://rimora.test/api", { method: "POST" }), 100);
  assert.equal(text, "");
});
