import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { env } from "../../src/config/env.js";
import { createCompletion, createEmbedding } from "../../src/modules/ai/ai.service.js";

const originalFetch = globalThis.fetch;
const originalConfig = {
  key: env.AI_API_KEY,
  baseUrl: env.AI_BASE_URL,
  provider: env.AI_PROVIDER,
  model: env.AI_MODEL,
  embeddingModel: env.AI_EMBEDDING_MODEL,
  timeout: env.AI_TIMEOUT_MS,
  retries: env.AI_MAX_RETRIES,
  fallback: env.AI_FALLBACK_MODEL,
};

afterEach(() => {
  globalThis.fetch = originalFetch;
  env.AI_API_KEY = originalConfig.key;
  env.AI_BASE_URL = originalConfig.baseUrl;
  env.AI_PROVIDER = originalConfig.provider;
  env.AI_MODEL = originalConfig.model;
  env.AI_EMBEDDING_MODEL = originalConfig.embeddingModel;
  env.AI_TIMEOUT_MS = originalConfig.timeout;
  env.AI_MAX_RETRIES = originalConfig.retries;
  env.AI_FALLBACK_MODEL = originalConfig.fallback;
});

test("Gemini chat uses the OpenAI-compatible chat completions endpoint", async () => {
  env.AI_API_KEY = "test-gemini-key";
  env.AI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai";
  env.AI_PROVIDER = "gemini";
  env.AI_MODEL = "gemini-3.8-flash";

  let requestedUrl = "";
  let requestBody: Record<string, unknown> = {};
  globalThis.fetch = (async (input, init) => {
    requestedUrl = String(input);
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-gemini-key");
    return new Response(JSON.stringify({
      model: "gemini-3.8-flash",
      choices: [{ message: { content: "Hello from Gemini" } }],
      usage: { prompt_tokens: 12, completion_tokens: 7 },
    }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;

  const result = await createCompletion([{ role: "user", content: "Hello" }]);
  assert.equal(requestedUrl, "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
  assert.equal(requestBody.model, "gemini-3.8-flash");
  assert.equal(result.content, "Hello from Gemini");
  assert.equal(result.provider, "gemini");
  assert.equal(result.inputTokens, 12);
  assert.equal(result.outputTokens, 7);
});

test("Gemini embeddings request 384 dimensions with the retrieval task type", async () => {
  env.AI_API_KEY = "test-gemini-key";
  env.AI_EMBEDDING_MODEL = "gemini-embedding-001";

  let requestedUrl = "";
  let requestBody: Record<string, unknown> = {};
  globalThis.fetch = (async (input, init) => {
    requestedUrl = String(input);
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    assert.equal(new Headers(init?.headers).get("x-goog-api-key"), "test-gemini-key");
    return new Response(JSON.stringify({ embedding: { values: Array.from({ length: 384 }, (_, index) => index / 384) } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;

  const result = await createEmbedding("How much did I spend?", "RETRIEVAL_QUERY");
  assert.equal(requestedUrl, "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent");
  assert.equal(requestBody.taskType, "RETRIEVAL_QUERY");
  assert.equal(requestBody.outputDimensionality, 384);
  assert.equal(result?.length, 384);
});

test("Gemini knowledge embeddings use RETRIEVAL_DOCUMENT", async () => {
  env.AI_API_KEY = "test-gemini-key";
  env.AI_EMBEDDING_MODEL = "gemini-embedding-001";

  let requestBody: Record<string, unknown> = {};
  globalThis.fetch = (async (_input, init) => {
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(JSON.stringify({ embedding: { values: Array(384).fill(0.25) } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;

  const result = await createEmbedding("Knowledge title and content", "RETRIEVAL_DOCUMENT");
  assert.equal(requestBody.taskType, "RETRIEVAL_DOCUMENT");
  assert.equal(result?.length, 384);
});

test("Gemini embeddings reject vectors that do not match VECTOR(384)", async () => {
  env.AI_API_KEY = "test-gemini-key";
  env.AI_EMBEDDING_MODEL = "gemini-embedding-001";
  globalThis.fetch = (async () => new Response(JSON.stringify({ embedding: { values: [0.1, 0.2] } }), {
    status: 200,
    headers: { "content-type": "application/json" },
  })) as typeof fetch;

  await assert.rejects(createEmbedding("invalid vector"), /AI_EMBEDDING_DIMENSION_MISMATCH:expected_384/);
});


test("Gemini chat retries temporary 503 overload responses", async () => {
  env.AI_API_KEY = "test-gemini-key";
  env.AI_MAX_RETRIES = 1;
  env.AI_FALLBACK_MODEL = undefined;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    if (calls === 1) return new Response(JSON.stringify({ error: { code: 503, status: "UNAVAILABLE" } }), { status: 503 });
    return new Response(JSON.stringify({ choices: [{ message: { content: "Recovered" } }] }), { status: 200 });
  }) as typeof fetch;
  const result = await createCompletion([{ role: "user", content: "hello" }]);
  assert.equal(calls, 2);
  assert.equal(result.content, "Recovered");
});

test("Gemini chat uses configured fallback model after retryable provider failure", async () => {
  env.AI_API_KEY = "test-gemini-key";
  env.AI_MAX_RETRIES = 0;
  env.AI_FALLBACK_MODEL = "gemini-fallback-test";
  const requestedModels: string[] = [];
  globalThis.fetch = (async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { model: string };
    requestedModels.push(body.model);
    if (body.model === env.AI_MODEL) return new Response("busy", { status: 503 });
    return new Response(JSON.stringify({ model: body.model, choices: [{ message: { content: "Fallback response" } }] }), { status: 200 });
  }) as typeof fetch;
  const result = await createCompletion([{ role: "user", content: "hello" }]);
  assert.deepEqual(requestedModels, [env.AI_MODEL, "gemini-fallback-test"]);
  assert.equal(result.model, "gemini-fallback-test");
});
