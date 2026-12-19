import { env } from "../../config/env.js";

export interface AiMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_call_id?: string;
  tool_calls?: AiToolCall[];
}

export interface AiToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface AiToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export interface AiCompletion {
  content: string;
  model: string;
  provider: string;
  inputTokens: number | null;
  outputTokens: number | null;
  toolCalls?: AiToolCall[];
}

export class AiProviderError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly retryable: boolean,
  ) {
    super(message);
    this.name = "AiProviderError";
  }
}

const RETRYABLE_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

function retryDelay(response: Response | null, attempt: number): number {
  const retryAfter = response?.headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return Math.min(8_000, Math.max(250, seconds * 1_000));
    const dateDelay = Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(dateDelay) && dateDelay > 0) return Math.min(8_000, dateDelay);
  }
  return Math.min(4_000, 400 * 2 ** attempt);
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function requestChatModel(
  model: string,
  messages: AiMessage[],
  tools?: AiToolDefinition[],
): Promise<AiCompletion> {
  const baseUrl = env.AI_BASE_URL.replace(/\/$/, "");
  let lastError: unknown;
  const attempts = Math.max(1, Math.min(4, env.AI_MAX_RETRIES + 1));

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    let response: Response | null = null;
    try {
      const requestBody: Record<string, unknown> = { model, messages, temperature: 0.2 };
      if (tools && tools.length > 0) {
        requestBody.tools = tools;
        requestBody.tool_choice = "auto";
      }
      response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${env.AI_API_KEY}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(env.AI_TIMEOUT_MS),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        const error = new AiProviderError(
          response.status,
          `AI_PROVIDER_ERROR:${response.status}:${detail.slice(0, 700)}`,
          RETRYABLE_STATUSES.has(response.status),
        );
        if (!error.retryable || attempt === attempts - 1) throw error;
        lastError = error;
        await wait(retryDelay(response, attempt));
        continue;
      }

      const payload: unknown = await response.json();
      if (!payload || typeof payload !== "object") throw new Error("AI_PROVIDER_INVALID_RESPONSE");
      const root = payload as {
        model?: unknown;
        choices?: Array<{ message?: { content?: unknown; tool_calls?: AiToolCall[] } }>;
        usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
      };
      const messageObj = root.choices?.[0]?.message;
      const content = typeof messageObj?.content === "string" ? messageObj.content.trim() : "";
      const toolCalls = Array.isArray(messageObj?.tool_calls) && messageObj.tool_calls.length > 0
        ? messageObj.tool_calls
        : undefined;
      if (!content && !toolCalls) throw new Error("AI_PROVIDER_EMPTY_RESPONSE");
      return {
        content,
        model: typeof root.model === "string" ? root.model : model,
        provider: env.AI_PROVIDER,
        inputTokens: typeof root.usage?.prompt_tokens === "number" ? root.usage.prompt_tokens : null,
        outputTokens: typeof root.usage?.completion_tokens === "number" ? root.usage.completion_tokens : null,
        ...(toolCalls ? { toolCalls } : {}),
      };
    } catch (error) {
      if (error instanceof AiProviderError) throw error;
      lastError = error;
      // Network errors and request timeouts are transient; do not retry malformed responses.
      const transient = error instanceof TypeError || (error instanceof Error && error.name === "TimeoutError");
      if (!transient || attempt === attempts - 1) throw error;
      await wait(retryDelay(response, attempt));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("AI_PROVIDER_UNAVAILABLE");
}

/** Gemini chat adapter with bounded retries and an optional configured fallback model. */
export async function createCompletion(messages: AiMessage[], tools?: AiToolDefinition[]): Promise<AiCompletion> {
  if (!env.AI_API_KEY) throw new Error("AI_NOT_CONFIGURED");
  try {
    return await requestChatModel(env.AI_MODEL, messages, tools);
  } catch (primaryError) {
    const fallback = env.AI_FALLBACK_MODEL?.trim();
    if (!fallback || fallback === env.AI_MODEL || !(primaryError instanceof AiProviderError) || !primaryError.retryable) {
      throw primaryError;
    }
    return requestChatModel(fallback, messages, tools);
  }
}

export type EmbeddingTaskType = "RETRIEVAL_QUERY" | "RETRIEVAL_DOCUMENT";

/** Gemini native embeddings. The database schema is VECTOR(384). */
export async function createEmbedding(
  input: string,
  taskType: EmbeddingTaskType = "RETRIEVAL_QUERY",
): Promise<number[] | null> {
  if (!env.AI_API_KEY || !env.AI_EMBEDDING_MODEL) return null;
  const model = env.AI_EMBEDDING_MODEL.replace(/^models\//, "").trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:embedContent`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "x-goog-api-key": env.AI_API_KEY, "content-type": "application/json" },
    body: JSON.stringify({ content: { parts: [{ text: input }] }, taskType, outputDimensionality: 384 }),
    signal: AbortSignal.timeout(env.AI_TIMEOUT_MS),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`AI_EMBEDDING_ERROR:${response.status}:${detail.slice(0, 500)}`);
  }
  const payload: unknown = await response.json();
  if (!payload || typeof payload !== "object") throw new Error("AI_EMBEDDING_INVALID_RESPONSE");
  const vector = (payload as { embedding?: { values?: unknown } }).embedding?.values;
  if (!Array.isArray(vector) || vector.length !== 384 || !vector.every((value) => typeof value === "number" && Number.isFinite(value))) {
    throw new Error("AI_EMBEDDING_DIMENSION_MISMATCH:expected_384");
  }
  return vector as number[];
}
