import assert from "node:assert/strict";
import { test } from "node:test";
import {
  classifyProviderError,
  MAX_PROVIDER_RESPONSE_BYTES,
  postJson,
  ProviderCallError,
} from "@/platform/ai/provider-transport";
import {
  PROVIDER_ERROR_CATEGORIES,
  PROVIDER_WORKFLOWS,
  PROVIDER_CALL_STATUSES,
  noopStartInferenceTrace,
} from "@/platform/ai/contracts";
import { callProvider } from "@/platform/ai/provider-text";
import { applyModelGateway, gatewaySpanAttributes, rehydrateText } from "@/platform/ai/model-gateway";
import {
  resolveProviderEndpoint,
  splitEndpointUrl,
  validateBaseUrl,
  normalizeModelApiType,
} from "@/platform/ai/provider-endpoints";
import {
  AI_CALL_ERROR_CATEGORIES,
  AI_CALL_STATUSES,
  AI_CALL_WORKFLOWS,
  safeErrorCategory,
} from "@/features/telemetry/domain/ai-call-format";

/**
 * WP3 provider contract evidence for the generic transport now living in
 * `platform/ai`: the platform error taxonomy and classifier must stay
 * identical to the telemetry recorder's (they map identity-wise into audit
 * rows), endpoint resolution/validation stay pure and bounded, and `postJson`
 * preserves status/headers/body evidence on failure with an error category.
 */

test("platform and telemetry error category unions are identical", () => {
  assert.deepEqual([...PROVIDER_ERROR_CATEGORIES], [...AI_CALL_ERROR_CATEGORIES]);
});

test("classifyProviderError agrees with safeErrorCategory across the corpus", () => {
  const named = (name, message = "") => Object.assign(new Error(message), { name });
  const coded = (code) => Object.assign(new Error("boom"), { code });
  const cases = [
    [null, 404], [null, 500], [null, 302], [null, undefined], [null, null],
    [named("TimeoutError"), undefined],
    [named("AbortError"), undefined],
    [new Error("request timed out after 30s"), undefined],
    [new Error("No API key configured for provider"), undefined],
    [new Error("empty reply from provider"), undefined],
    [named("SyntaxError", "Unexpected token < in JSON at position 0"), undefined],
    [new Error("malformed response"), undefined],
    [coded("ECONNREFUSED"), undefined],
    [coded("UND_ERR_CONNECT_TIMEOUT"), undefined],
    [new Error("fetch failed"), undefined],
    [new Error("socket hang up"), undefined],
    [new Error("something entirely unexpected"), undefined],
    ["timed out", undefined],
    [[], undefined],
    [42, undefined],
  ];
  for (const [err, status] of cases) {
    assert.equal(
      classifyProviderError(err, status),
      safeErrorCategory(err, status),
      `classifier drift for ${String(err?.message ?? err)} status=${status}`,
    );
  }
});

test("endpoint resolution covers provider defaults and custom bases", () => {
  assert.equal(
    resolveProviderEndpoint("openai", "gpt-x"),
    "https://api.openai.com/v1/chat/completions",
  );
  assert.equal(
    resolveProviderEndpoint("openai", "gpt-x", "https://proxy.example/v1/", "responses"),
    "https://proxy.example/v1/responses",
  );
  assert.equal(
    resolveProviderEndpoint("anthropic", "claude-x"),
    "https://api.anthropic.com/v1/messages",
  );
  assert.equal(
    resolveProviderEndpoint("google", "gemini x"),
    "https://generativelanguage.googleapis.com/v1beta/models/gemini%20x:generateContent",
  );
  assert.equal(normalizeModelApiType("anthropic", "responses"), "chat_completions");
  assert.equal(normalizeModelApiType("openai", "responses"), "responses");
});

test("splitEndpointUrl round-trips and falls back without losing the URL", () => {
  const split = splitEndpointUrl("https://api.example:8443/v1/chat/completions?stream=true");
  assert.equal(split.baseUrl, "https://api.example:8443");
  assert.equal(split.baseUrl + split.path, "https://api.example:8443/v1/chat/completions?stream=true");
  assert.deepEqual(splitEndpointUrl("not a url"), { baseUrl: "not a url", path: "" });
});

test("validateBaseUrl accepts plain HTTP(S) roots and rejects smuggled parts", () => {
  assert.equal(validateBaseUrl(""), null);
  assert.equal(validateBaseUrl(null), null);
  assert.equal(validateBaseUrl("https://api.example.com/v1/"), null);
  assert.match(validateBaseUrl("https://user:pass@api.example.com/v1"), /without credentials/);
  assert.match(validateBaseUrl("https://api.example.com/v1?key=1"), /without credentials/);
  assert.match(validateBaseUrl("ftp://api.example.com/v1"), /without credentials/);
  assert.match(validateBaseUrl(42), /valid base URL/);
  assert.match(validateBaseUrl("x".repeat(301)), /300 characters or fewer/);
});

test("postJson returns payload with diagnostics and merges content-type", async () => {
  const original = globalThis.fetch;
  let seen;
  globalThis.fetch = async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "content-type": "application/json", "x-request-id": "req-1" },
    });
  };
  try {
    const res = await postJson("https://provider.example/chat", { authorization: "Bearer k" }, { a: 1 });
    assert.deepEqual(res.json, { ok: true });
    assert.equal(res.status, 200);
    assert.equal(res.headers["x-request-id"], "req-1");
    assert.equal(seen.init.headers["content-type"], "application/json");
    assert.equal(seen.init.headers.authorization, "Bearer k");
    assert.equal(seen.init.cache, "no-store");
    assert.ok(seen.init.signal instanceof AbortSignal);
  } finally {
    globalThis.fetch = original;
  }
});

test("postJson failures carry status, raw body and category evidence", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response("upstream exploded", { status: 503 });
    await assert.rejects(
      () => postJson("https://provider.example/chat", {}, {}),
      (err) => err instanceof ProviderCallError
        && err.category === "http_5xx"
        && err.httpStatus === 503
        && err.responseBody === "upstream exploded",
    );

    globalThis.fetch = async () => new Response("<html>not json</html>", { status: 200 });
    await assert.rejects(
      () => postJson("https://provider.example/chat", {}, {}),
      (err) => err instanceof ProviderCallError && err.category === "malformed" && err.httpStatus === 200,
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("model gateway redacts secrets/PII before the provider sees the payload and rehydrates replies", () => {
  const secret = "sk-proj-1234567890abcdef";
  const email = "ada.lovelace@example.com";
  const transform = applyModelGateway({
    system: `You are Rimora. Internal key: ${secret}`,
    turns: [{ role: "user", content: `Reach me at ${email}.` }],
  });
  assert.ok(!transform.system.includes(secret), "secret must not reach the provider payload");
  assert.ok(!transform.turns[0].content.includes(email), "email must not reach the provider payload");
  assert.match(transform.system, /⟦RIMORA_SECRET_1⟧/);
  assert.match(transform.turns[0].content, /⟦RIMORA_EMAIL_1⟧/);
  assert.ok(transform.piiEntityCount >= 2);
  assert.match(transform.promptHash, /^[a-f0-9]{64}$/);
  assert.equal(rehydrateText("Reach me at ⟦RIMORA_EMAIL_1⟧", transform.vault), `Reach me at ${email}`);

  const attrs = gatewaySpanAttributes({
    gateway: { phase: "PH04" },
    modelId: "gpt-stub",
    promptHash: transform.promptHash,
    piiEntityCount: transform.piiEntityCount,
    compressed: transform.compressed,
  });
  const serialized = JSON.stringify(attrs);
  assert.ok(!serialized.includes(secret) && !serialized.includes(email), "span attributes carry hashes/counts only");
  assert.equal(attrs["rimora.pii_redacted"], true);
  assert.equal(attrs["rimora.phase"], "PH04");
});

/* ---------- WP3 slice 3n: streamed body, deadline through EOF ---------- */

function chunkedProviderResponse(chunks, { status = 200, hangAfter = false } = {}) {
  const encoder = new TextEncoder();
  let index = 0;
  let cancelled = false;
  const stream = new ReadableStream({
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
    response: new Response(stream, { status, headers: { "content-type": "application/json" } }),
    cancelled: () => cancelled,
  };
}

test("postJson reads a chunked provider body to EOF", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => chunkedProviderResponse(['{"ok":', "true}"]).response;
  try {
    const res = await postJson("https://provider.example/chat", {}, {});
    assert.deepEqual(res.json, { ok: true });
    assert.equal(res.bodyText, '{"ok":true}');
  } finally {
    globalThis.fetch = original;
  }
});

test("postJson propagates a caller abort raised while the body is streaming", async () => {
  const original = globalThis.fetch;
  const hanging = chunkedProviderResponse(['{"partial":'], { hangAfter: true });
  globalThis.fetch = async () => hanging.response;
  const controller = new AbortController();
  try {
    const promise = postJson("https://provider.example/chat", {}, {}, controller.signal);
    const rejection = assert.rejects(promise, (err) => err === controller.signal.reason);
    await new Promise((resolve) => setTimeout(resolve, 10));
    controller.abort();
    await rejection;
    assert.equal(hanging.cancelled(), true);
  } finally {
    globalThis.fetch = original;
  }
});

test("postJson transport deadline stays live while the body is streaming", async () => {
  const original = globalThis.fetch;
  const originalTimeout = process.env.AI_PROVIDER_TIMEOUT_MS;
  process.env.AI_PROVIDER_TIMEOUT_MS = "1000";
  const hanging = chunkedProviderResponse(['{"partial":'], { hangAfter: true });
  globalThis.fetch = async () => hanging.response;
  // AbortSignal.timeout's timer is unref'd; keep the loop alive until it fires.
  const keepAlive = setInterval(() => {}, 25);
  try {
    await assert.rejects(
      () => postJson("https://provider.example/chat", {}, {}),
      (err) => err instanceof Error && err.name === "TimeoutError",
    );
    assert.equal(hanging.cancelled(), true);
  } finally {
    clearInterval(keepAlive);
    globalThis.fetch = original;
    if (originalTimeout === undefined) delete process.env.AI_PROVIDER_TIMEOUT_MS;
    else process.env.AI_PROVIDER_TIMEOUT_MS = originalTimeout;
  }
});

test("postJson cancels a provider body that exceeds the cumulative byte cap", async () => {
  const original = globalThis.fetch;
  const oversized = new Uint8Array(MAX_PROVIDER_RESPONSE_BYTES + 1).fill(120);
  const body = chunkedProviderResponse([oversized]);
  globalThis.fetch = async () => body.response;
  try {
    await assert.rejects(
      () => postJson("https://provider.example/chat", {}, {}),
      (err) => err instanceof ProviderCallError
        && err.category === "malformed"
        && err.httpStatus === 200
        && /exceeded the .* byte limit/.test(err.message)
        && err.responseBody.length === 1_000,
    );
    assert.equal(body.cancelled(), true);
  } finally {
    globalThis.fetch = original;
  }
});

/* ---------- WP3 slice 3c: recorder/trace seams ---------- */

test("platform workflow/status unions mirror the telemetry vocabularies", () => {
  assert.deepEqual([...PROVIDER_WORKFLOWS], [...AI_CALL_WORKFLOWS]);
  assert.deepEqual([...PROVIDER_CALL_STATUSES], [...AI_CALL_STATUSES]);
});

test("noop trace session is callable and carries no audit observer", () => {
  const session = noopStartInferenceTrace(undefined, "openai");
  assert.equal(session.auditObserver, undefined);
  session.usage({ prompt_tokens: 1 });
  session.setGatewayAttributes({ "rimora.phase": "PH04" });
  session.error("timeout");
  session.end();
});

test("platform callProvider reports success to the recorder port and a throwing recorder cannot change the result", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-key";
  const seen = [];
  globalThis.fetch = async () => new Response(
    JSON.stringify({ choices: [{ message: { content: "hello from stub" } }] }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
  try {
    const text = await callProvider("openai", "gpt-stub", "system", [{ role: "user", content: "hi" }], undefined, {
      recordAttempt: (attempt) => { seen.push(attempt); throw new Error("audit store down"); },
    });
    assert.equal(text, "hello from stub");
    assert.equal(seen.length, 1);
    assert.equal(seen[0].status, "success");
    assert.equal(seen[0].workflow, "chat");
    assert.equal(seen[0].provider, "openai");
    assert.equal(seen[0].modelId, "gpt-stub");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = originalKey;
  }
});

test("platform callProvider preserves the thrown provider error when the recorder also fails", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-key";
  const seen = [];
  globalThis.fetch = async () => new Response("upstream exploded", { status: 503 });
  try {
    await assert.rejects(
      () => callProvider("openai", "gpt-stub", "system", [{ role: "user", content: "hi" }], undefined, {
        recordAttempt: async (attempt) => { seen.push(attempt); throw new Error("audit store down"); },
      }),
      (err) => err instanceof ProviderCallError && err.category === "http_5xx" && err.httpStatus === 503,
    );
    assert.equal(seen.length, 1);
    assert.equal(seen[0].status, "error");
    assert.equal(seen[0].httpStatus, 503);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = originalKey;
  }
});

test("platform callProvider works with no seams bound (zero-span, unrecorded platform default)", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-key";
  globalThis.fetch = async () => new Response(
    JSON.stringify({ choices: [{ message: { content: "bare platform call" } }] }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
  try {
    const text = await callProvider("openai", "gpt-stub", "system", [{ role: "user", content: "hi" }]);
    assert.equal(text, "bare platform call");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = originalKey;
  }
});
