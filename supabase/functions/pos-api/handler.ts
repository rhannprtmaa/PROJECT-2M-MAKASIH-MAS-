interface Config {
  restUrl: string;
  apiKey: string;
  origins: string[];
}

const errors = {
  VALIDATION_ERROR: [400, "Periksa nama dan jenis bisnis."],
  UNAUTHENTICATED: [401, "Login diperlukan atau sesi sudah kedaluwarsa."],
  FORBIDDEN: [403, "Akses tidak diizinkan."],
  NOT_FOUND: [404, "Endpoint tidak ditemukan."],
  METHOD_NOT_ALLOWED: [405, "Metode HTTP tidak diizinkan."],
  IDEMPOTENCY_CONFLICT: [409, "Akun sudah terhubung ke bisnis dengan data berbeda."],
  PAYLOAD_TOO_LARGE: [413, "Ukuran permintaan terlalu besar."],
  SERVICE_UNAVAILABLE: [503, "Layanan belum dapat diakses. Silakan coba lagi."],
} as const;

type ErrorCode = keyof typeof errors;

function parseBusiness(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (Object.keys(value).some((key) => key !== "name" && key !== "kind")) return null;
  const { name, kind = "kantin" } = value as Record<string, unknown>;
  if (typeof name !== "string" || !name.trim() || [...name.trim()].length > 120) return null;
  if (kind !== "kantin" && kind !== "cafe") return null;
  return { name: name.trim(), kind };
}

export function createHandler(config: Config, request: typeof fetch = fetch) {
  return async (req: Request): Promise<Response> => {
    const headers = new Headers({ "Cache-Control": "no-store", Vary: "Origin" });
    const fail = (code: ErrorCode) => {
      const [status, message] = errors[code];
      return Response.json({ error: { code, message } }, { status, headers });
    };
    const origin = req.headers.get("Origin");
    if (origin) {
      if (!config.origins.includes(origin)) return fail("FORBIDDEN");
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      headers.set(
        "Access-Control-Allow-Headers",
        "authorization, apikey, content-type, x-client-info, x-order-token",
      );
    }
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });

    const path = new URL(req.url).pathname.replace(/^\/(?:functions\/v1\/)?pos-api(?=\/)/, "");
    const health = path === "/health" || path === "/v1/health";
    const onboarding = path === "/v1/business/onboarding";
    if (!health && !onboarding && path !== "/v1/me") return fail("NOT_FOUND");
    const method = onboarding ? "POST" : "GET";
    if (req.method !== method) {
      headers.set("Allow", `${method}, OPTIONS`);
      return fail("METHOD_NOT_ALLOWED");
    }
    if (health) return Response.json({ data: { status: "ok" } }, { headers });

    const authorization = req.headers.get("Authorization");
    if (!authorization || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/i.test(authorization)) {
      return fail("UNAUTHENTICATED");
    }
    let body = "{}";
    if (onboarding) {
      if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
        return fail("VALIDATION_ERROR");
      }
      try {
        const reader = req.body?.getReader();
        if (!reader) return fail("VALIDATION_ERROR");
        const bytes = new Uint8Array(4096);
        let size = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (size + value.length > bytes.length) {
            await reader.cancel();
            return fail("PAYLOAD_TOO_LARGE");
          }
          bytes.set(value, size);
          size += value.length;
        }
        const business = parseBusiness(JSON.parse(new TextDecoder().decode(bytes.subarray(0, size))));
        if (!business) return fail("VALIDATION_ERROR");
        body = JSON.stringify(business);
      } catch {
        return fail("VALIDATION_ERROR");
      }
    }

    // PostgREST verifies the signature/expiry and executes as the JWT's role.
    // Only authenticated has EXECUTE; the DB derives identity from auth.uid().
    const rpc = onboarding ? "onboard_business" : "get_me";
    try {
      const result = await request(`${config.restUrl}/rpc/${rpc}`, {
        method: "POST",
        headers: { apikey: config.apiKey, Authorization: authorization, "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(8000),
      });
      if (!result.ok) {
        await result.body?.cancel();
        switch (result.status) {
          case 400:
            return fail("VALIDATION_ERROR");
          case 401:
            return fail("UNAUTHENTICATED");
          case 403:
            return fail("FORBIDDEN");
          case 409:
            return fail("IDEMPOTENCY_CONFLICT");
          default:
            return fail("SERVICE_UNAVAILABLE");
        }
      }
      return Response.json({ data: await result.json() }, { headers });
    } catch {
      return fail("SERVICE_UNAVAILABLE");
    }
  };
}
