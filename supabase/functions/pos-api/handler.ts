import {
  type Config,
  errors,
  type ErrorCode,
  type RequestContext,
  type Route,
} from "./context.ts";
import { masterRoutes } from "./master.ts";
import { orderRoutes } from "./orders.ts";
import { callAdmin, callRpc, callServiceRpc } from "./rpc.ts";
import { parseBusiness } from "./validation.ts";

function storageBase(config: Config): string {
  if (config.storagePublicUrl) return config.storagePublicUrl.replace(/\/+$/, "");
  const rest = config.restUrl.replace(/\/+$/, "");
  if (rest.endsWith("/rest/v1")) {
    return `${rest.slice(0, -"/rest/v1".length)}/storage/v1/object/public/menu-images`;
  }
  return `${rest}/storage/v1/object/public/menu-images`;
}

const coreRoutes: Route[] = [
  {
    public: true,
    pattern: /^(?:\/v1)?\/health$/,
    methods: {
      GET: (ctx) => ctx.json({ status: "ok" }),
    },
  },
  {
    pattern: /^\/v1\/me$/,
    methods: {
      GET: async (ctx) => {
        const result = await ctx.rpc("get_me", {});
        if (!result.ok) return ctx.fail(result.code, result.message);
        return ctx.json(result.data);
      },
    },
  },
  {
    pattern: /^\/v1\/business\/onboarding$/,
    methods: {
      POST: async (ctx) => {
        const body = await ctx.readJson(4096);
        if (!body.ok) return ctx.fail(body.code);
        const business = parseBusiness(body.value);
        if (!business) return ctx.fail("VALIDATION_ERROR");
        const result = await ctx.rpc("onboard_business", business);
        if (!result.ok) return ctx.fail(result.code, result.message);
        return ctx.json(result.data);
      },
    },
  },
];

const routes: Route[] = [...coreRoutes, ...masterRoutes, ...orderRoutes];

export function createHandler(config: Config, request: typeof fetch = fetch) {
  return async (req: Request): Promise<Response> => {
    const headers = new Headers({ "Cache-Control": "no-store", Vary: "Origin" });
    const fail = (code: ErrorCode, message?: string): Response => {
      const [status, defaultMessage] = errors[code];
      return Response.json(
        { error: { code, message: message ?? defaultMessage } },
        { status, headers: new Headers(headers) },
      );
    };
    const json = (data: unknown, status = 200): Response =>
      Response.json({ data }, { status, headers: new Headers(headers) });

    const origin = req.headers.get("Origin");
    if (origin) {
      if (!config.origins.includes(origin)) return fail("FORBIDDEN");
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS");
      headers.set(
        "Access-Control-Allow-Headers",
        "authorization, apikey, content-type, x-client-info, x-order-token",
      );
    }
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });

    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/(?:functions\/v1\/)?pos-api(?=\/)/, "");
    const route = routes.find((candidate) => candidate.pattern.test(path));
    if (!route) return fail("NOT_FOUND");
    const handler = route.methods[req.method];
    if (!handler) {
      headers.set("Allow", `${Object.keys(route.methods).join(", ")}, OPTIONS`);
      return fail("METHOD_NOT_ALLOWED");
    }
    const match = route.pattern.exec(path)!;
    const authorization = req.headers.get("Authorization");
    if (!route.public) {
      if (!authorization || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/i.test(authorization)) {
        return fail("UNAUTHENTICATED");
      }
    }

    const ctx: RequestContext = {
      config,
      request,
      headers: req.headers,
      url,
      authorization,
      fail,
      json,
      readJson: async (maxBytes = 16384) => {
        const contentType = req.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
        if (contentType !== "application/json" || !req.body) {
          return { ok: false, code: "VALIDATION_ERROR" };
        }
        try {
          const reader = req.body.getReader();
          const bytes = new Uint8Array(maxBytes);
          let size = 0;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (size + value.length > bytes.length) {
              await reader.cancel();
              return { ok: false, code: "PAYLOAD_TOO_LARGE" };
            }
            bytes.set(value, size);
            size += value.length;
          }
          const parsed = JSON.parse(new TextDecoder().decode(bytes.subarray(0, size)));
          return { ok: true, value: parsed };
        } catch {
          return { ok: false, code: "VALIDATION_ERROR" };
        }
      },
      rpc: (name, args, withAuth = true) =>
        callRpc(config, request, name, args, withAuth ? authorization : undefined),
      rpcService: (name, args) => callServiceRpc(config, request, name, args),
      admin: (method, adminPath, body) => callAdmin(config, request, method, adminPath, body),
      imageUrl: (pathValue) =>
        pathValue ? `${storageBase(config)}/${pathValue}` : null,
    };
    return await handler(ctx, match);
  };
}
