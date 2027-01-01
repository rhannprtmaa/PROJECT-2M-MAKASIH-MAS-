import { createHandler } from "../supabase/functions/pos-api/handler.ts";

const origin = "http://localhost:5173";
const config = { restUrl: "https://example.test/rest/v1", apiKey: "public-key", origins: [origin] };
const base = "http://localhost/functions/v1/pos-api";
const headers = { "Content-Type": "application/json", Authorization: "Bearer test.user.jwt", Origin: origin };
const post = (body: string) =>
  new Request(`${base}/v1/business/onboarding`, { method: "POST", headers, body });

function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

Deno.test("health, CORS allowlist, and unknown routes do not require the database", async () => {
  const handle = createHandler(config);
  for (const path of ["/health", "/v1/health"]) {
    const res = await handle(new Request(base + path));
    equal(await res.json(), { data: { status: "ok" } });
  }
  const preflight = await handle(new Request(`${base}/v1/me`, { method: "OPTIONS", headers }));
  equal(preflight.status, 204);
  equal(preflight.headers.get("Access-Control-Allow-Origin"), origin);
  const blocked = await handle(new Request(`${base}/v1/me`, { headers: { Origin: "https://other.test" } }));
  equal(blocked.status, 403);
  equal(blocked.headers.get("Access-Control-Allow-Origin"), null);
  equal((await handle(new Request(`${base}/v1/other`))).status, 404);
  equal((await handle(new Request(`${base}/v1/business/onboarding`))).status, 405);
});

Deno.test("reject malformed input, missing JWT, and attempts to select an identity", async () => {
  const handle = createHandler(config);
  equal((await handle(new Request(`${base}/v1/me`))).status, 401);
  for (
    const invalid of [
      "{",
      "null",
      "[]",
      "{}",
      '{"name":" "}',
      '{"name":"x","kind":"foo"}',
      '{"name":"x","role":"kasir"}',
      '{"name":"x","business_id":"other"}',
      JSON.stringify({ name: "x".repeat(121) }),
    ]
  ) {
    equal((await handle(post(invalid))).status, 400);
  }
  equal((await handle(post("x".repeat(4097)))).status, 413);
});

Deno.test("forward the user JWT and a normalized onboarding request with the configured public key", async () => {
  let called = false;
  const handle = createHandler(config, (url, init) => {
    called = true;
    equal(url, `${config.restUrl}/rpc/onboard_business`);
    equal(new Headers(init?.headers).get("Authorization"), headers.Authorization);
    equal(new Headers(init?.headers).get("apikey"), config.apiKey);
    equal(JSON.parse(String(init?.body)), { name: "Kantin", kind: "kantin" });
    return Promise.resolve(Response.json({ default_outlet_id: "outlet" }));
  });
  const response = await handle(post('{"name":" Kantin "}'));
  equal(called, true);
  equal(response.headers.get("Cache-Control"), "no-store");
  equal(await response.json(), { data: { default_outlet_id: "outlet" } });
});

Deno.test("translate database errors without returning database details", async () => {
  for (
    const [status, code] of [
      [401, "UNAUTHENTICATED"],
      [403, "FORBIDDEN"],
      [409, "IDEMPOTENCY_CONFLICT"],
      [500, "SERVICE_UNAVAILABLE"],
    ] as const
  ) {
    const handle = createHandler(config, () => Promise.resolve(new Response("private details", { status })));
    const res = await handle(new Request(`${base}/v1/me`, { headers }));
    equal(res.status, status === 500 ? 503 : status);
    const body = await res.json();
    equal(body.error.code, code);
    equal(JSON.stringify(body).includes("private details"), false);
  }
});
