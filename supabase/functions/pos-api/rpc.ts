import { type AdminResult, type Config, errors, type ErrorCode, type RpcResult } from "./context.ts";

function fallbackCode(status: number): ErrorCode {
  switch (status) {
    case 400:
      return "VALIDATION_ERROR";
    case 401:
      return "UNAUTHENTICATED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 409:
      return "IDEMPOTENCY_CONFLICT";
    case 413:
      return "PAYLOAD_TOO_LARGE";
    case 429:
      return "RATE_LIMITED";
    default:
      return "SERVICE_UNAVAILABLE";
  }
}

function knownCode(value: unknown): ErrorCode | null {
  if (typeof value !== "string") return null;
  return Object.hasOwn(errors, value) ? (value as ErrorCode) : null;
}

export async function callRpc(
  config: Config,
  request: typeof fetch,
  name: string,
  args: Record<string, unknown>,
  authorization?: string | null,
): Promise<RpcResult> {
  const headers: Record<string, string> = {
    apikey: config.apiKey,
    "Content-Type": "application/json",
  };
  if (authorization) headers.Authorization = authorization;
  try {
    const response = await request(`${config.restUrl}/rpc/${name}`, {
      method: "POST",
      headers,
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) {
      const text = await response.text();
      return { ok: true, data: text ? JSON.parse(text) : null };
    }
    let code: ErrorCode | null = null;
    try {
      const text = await response.text();
      if (text) {
        const parsed = JSON.parse(text) as { message?: unknown };
        code = knownCode(parsed?.message);
      }
    } catch {
      code = null;
    }
    return { ok: false, code: code ?? fallbackCode(response.status) };
  } catch {
    return { ok: false, code: "SERVICE_UNAVAILABLE" };
  }
}

export async function callServiceRpc(
  config: Config,
  request: typeof fetch,
  name: string,
  args: Record<string, unknown>,
): Promise<RpcResult> {
  if (!config.serviceKey) return { ok: false, code: "SERVICE_UNAVAILABLE" };
  try {
    const response = await request(`${config.restUrl}/rpc/${name}`, {
      method: "POST",
      headers: {
        apikey: config.serviceKey,
        Authorization: `Bearer ${config.serviceKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) {
      const text = await response.text();
      return { ok: true, data: text ? JSON.parse(text) : null };
    }
    let code: ErrorCode | null = null;
    try {
      const text = await response.text();
      if (text) {
        const parsed = JSON.parse(text) as { message?: unknown };
        code = knownCode(parsed?.message);
      }
    } catch {
      code = null;
    }
    return { ok: false, code: code ?? "SERVICE_UNAVAILABLE" };
  } catch {
    return { ok: false, code: "SERVICE_UNAVAILABLE" };
  }
}

export async function callAdmin(
  config: Config,
  request: typeof fetch,
  method: string,
  path: string,
  body?: unknown,
): Promise<AdminResult> {
  if (!config.authUrl || !config.serviceKey) {
    return { ok: false, unavailable: true };
  }
  const base = config.authUrl.replace(/\/+$/, "");
  try {
    const response = await request(`${base}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.serviceKey}`,
        apikey: config.serviceKey,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    const text = await response.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    if (!response.ok) {
      return { ok: false, status: response.status, unavailable: false };
    }
    return { ok: true, status: response.status, data };
  } catch {
    return { ok: false, unavailable: true };
  }
}
