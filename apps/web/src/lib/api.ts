import { clearAuthSession, getAccessToken, setAuthSession } from "./auth";
import { getClientHeader, isNativeCapacitor } from "@/mobile/platform";
import { clearMobileRefreshToken, getMobileRefreshToken, saveMobileRefreshToken } from "@/mobile/secureStorage";

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:5000"
).replace(/\/$/, "");

let lastWarmAt = 0;

/**
 * Fires a lightweight non-blocking /health ping so Render free instances
 * start spinning up while the user reads the landing/login screen.
 */
export function warmBackend(): void {
  if (typeof window === "undefined") return;
  const now = Date.now();
  if (now - lastWarmAt < 120_000) return;
  lastWarmAt = now;
  void fetch(`${API_BASE_URL}/health`, {
    method: "GET",
    cache: "no-store",
    credentials: "omit",
  }).catch(() => {
    // Best-effort warmup only
  });
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly data?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

let refreshPromise: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const mobile = isNativeCapacitor();
      const storedRefresh = mobile ? await getMobileRefreshToken() : null;
      if (mobile && !storedRefresh) {
        clearAuthSession();
        return null;
      }

      const res = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: {
          "content-type": "application/json",
          ...getClientHeader(),
        },
        ...(storedRefresh ? { body: JSON.stringify({ refreshToken: storedRefresh }) } : {}),
      });
      if (!res.ok) {
        clearAuthSession();
        await clearMobileRefreshToken();
        return null;
      }
      const json = (await res.json()) as { data?: { accessToken?: string; refreshToken?: string } };
      const nextToken = json.data?.accessToken ?? null;
      if (nextToken) setAuthSession(nextToken);
      if (mobile && json.data?.refreshToken) {
        await saveMobileRefreshToken(json.data.refreshToken);
      }
      return nextToken;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {},
): Promise<T> {
  const execute = async (token: string | null) => {
    const headers = new Headers(options.headers || {});
    for (const [k, v] of Object.entries(getClientHeader())) {
      if (!headers.has(k)) headers.set(k, v);
    }
    if (options.body !== undefined && !(options.body instanceof FormData) && !(options.body instanceof ArrayBuffer) && !(options.body instanceof Uint8Array) && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    if (!options.skipAuth && token) {
      headers.set("authorization", `Bearer ${token}`);
    }
    return fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
      credentials: "include",
    });
  };

  let token = getAccessToken();
  if (!options.skipAuth && !token) {
    token = await refreshAccessToken();
  }

  const executeWithColdStartRetry = async (authToken: string | null): Promise<Response> => {
    const delays = [2000, 4000];
    for (let attempt = 0; attempt <= delays.length; attempt += 1) {
      try {
        const res = await execute(authToken);
        if (
          (res.status === 502 || res.status === 503 || res.status === 504) &&
          attempt < delays.length &&
          !options.signal?.aborted
        ) {
          await new Promise((r) => setTimeout(r, delays[attempt]));
          continue;
        }
        return res;
      } catch (err) {
        if (attempt >= delays.length || options.signal?.aborted) throw err;
        await new Promise((r) => setTimeout(r, delays[attempt]));
      }
    }
    return execute(authToken);
  };

  let response = await executeWithColdStartRetry(token);

  if (response.status === 401 && !options.skipAuth) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      response = await executeWithColdStartRetry(refreshed);
    }
  }

  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("text/csv")) {
    const text = await response.text();
    if (!response.ok) throw new ApiError(response.status, "EXPORT_ERROR", text);
    return text as unknown as T;
  }

  const payload = (await response.json().catch(() => null)) as {
    success?: boolean;
    code?: string;
    message?: string;
    data?: T & { refreshToken?: string };
  } | null;

  if (!response.ok) {
    throw new ApiError(
      response.status,
      payload?.code || "API_ERROR",
      payload?.message || `Request failed with status ${response.status}`,
      payload,
    );
  }

  if (isNativeCapacitor() && payload?.data && typeof payload.data === "object" && "refreshToken" in payload.data && typeof payload.data.refreshToken === "string") {
    await saveMobileRefreshToken(payload.data.refreshToken);
  }

  return payload as T;
}

export interface SseEventHandlers {
  onEvent: (event: string, data: unknown) => void;
  signal?: AbortSignal;
}

export async function streamSsePost(
  path: string,
  body: unknown,
  handlers: SseEventHandlers,
): Promise<void> {
  const openStream = async (token: string | null) =>
    fetch(`${API_BASE_URL}${path}`, {
      method: "POST",
      credentials: "include",
      signal: handlers.signal,
      headers: {
        "content-type": "application/json",
        ...getClientHeader(),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });

  let token = getAccessToken();
  if (!token) token = await refreshAccessToken();

  let res = await openStream(token);
  if (res.status === 401) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      res = await openStream(refreshed);
    }
  }

  if (!res.ok || !res.body) {
    const errPayload = (await res.json().catch(() => null)) as {
      code?: string;
      message?: string;
    } | null;
    throw new ApiError(
      res.status,
      errPayload?.code || "SSE_ERROR",
      errPayload?.message || "Unable to start AI stream.",
    );
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const flushBlock = (block: string) => {
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    const dataRaw = dataLines.join("\n").trim();
    if (!dataRaw) return;
    try {
      handlers.onEvent(eventName, JSON.parse(dataRaw));
    } catch {
      handlers.onEvent(eventName, dataRaw);
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() ?? "";

    for (const block of blocks) {
      if (block.trim()) flushBlock(block);
    }
  }

  if (buffer.trim()) {
    flushBlock(buffer);
  }
}
