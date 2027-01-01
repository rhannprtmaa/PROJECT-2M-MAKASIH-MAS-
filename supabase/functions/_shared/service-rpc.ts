export type RpcOutcome =
  | { ok: true; data: unknown }
  | { ok: false; code?: string; message?: string; status?: number };

export type RpcCall = (name: string, args: Record<string, unknown>) => Promise<RpcOutcome>;

export interface ServiceRpcConfig {
  restUrl: string;
  serviceKey: string;
  request?: typeof fetch;
  timeoutMs?: number;
}

export function createServiceRpcCaller(config: ServiceRpcConfig): RpcCall {
  const request = config.request ?? globalThis.fetch;
  const timeoutMs = config.timeoutMs ?? 8000;
  return async (name, args) => {
    const headers: Record<string, string> = {
      apikey: config.serviceKey,
      Authorization: `Bearer ${config.serviceKey}`,
      "Content-Type": "application/json",
    };
    try {
      const response = await request(`${config.restUrl.replace(/\/+$/, "")}/rpc/${name}`, {
        method: "POST",
        headers,
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await response.text();
      let parsed: unknown = null;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = null;
        }
      }
      if (response.ok) return { ok: true, data: parsed };
      let message: string | undefined;
      let code: string | undefined;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        if (typeof record.message === "string") message = record.message;
        if (typeof record.code === "string") code = record.code;
      }
      return { ok: false, status: response.status, code, message };
    } catch {
      return { ok: false, status: 0 };
    }
  };
}
