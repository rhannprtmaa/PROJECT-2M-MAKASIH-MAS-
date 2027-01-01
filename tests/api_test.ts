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

Deno.test("Stage 2: master routes enforce auth, validation, CORS methods, and pagination envelopes", async () => {
  const handle = createHandler(config, (_url, init) => {
    const body = JSON.parse(String(init?.body));
    const pOffset = body.p_offset as number;
    const rows = [{ id: "outlet-1" }, { id: "outlet-2" }, { id: "outlet-3" }];
    return Promise.resolve(Response.json(pOffset === 0 ? rows : rows.slice(0, 2)));
  });
  const preflight = await handle(new Request(`${base}/v1/outlets`, { method: "OPTIONS", headers }));
  equal(preflight.status, 204);
  equal(preflight.headers.get("Access-Control-Allow-Methods"), "GET, POST, PATCH, OPTIONS");
  equal((await handle(new Request(`${base}/v1/outlets`))).status, 401);
  equal(
    (await handle(new Request(`${base}/v1/outlets/not-a-uuid`, {
      method: "PATCH",
      headers,
      body: "{}",
    }))).status,
    400,
  );
  equal(
    (await handle(new Request(`${base}/v1/menu-items/${crypto.randomUUID()}/availability`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ is_available: "yes" }),
    }))).status,
    400,
  );
  const first = await handle(new Request(`${base}/v1/outlets?limit=2`, { headers }));
  equal(first.status, 200);
  const firstBody = await first.json();
  equal(firstBody.data.items.map((row: { id: string }) => row.id), ["outlet-1", "outlet-2"]);
  const cursor = firstBody.data.next_cursor;
  equal(typeof cursor, "string");
  const second = await handle(
    new Request(`${base}/v1/outlets?limit=2&cursor=${encodeURIComponent(cursor)}`, { headers }),
  );
  const secondBody = await second.json();
  equal(secondBody.data.items.map((row: { id: string }) => row.id), ["outlet-1", "outlet-2"]);
  equal(secondBody.data.next_cursor, null);
  equal((await handle(new Request(`${base}/v1/outlets?limit=0`, { headers }))).status, 400);
  equal((await handle(new Request(`${base}/v1/tables?cursor=${encodeURIComponent(cursor)}`, { headers }))).status, 400);
});

Deno.test("Stage 2: public resolve uses no user JWT and maps menu image URLs", async () => {
  let seenAuth: string | null = "unset";
  const handle = createHandler(
    { ...config, storagePublicUrl: "https://cdn.test/menu-images" },
    (url, init) => {
      seenAuth = new Headers(init?.headers).get("Authorization");
      equal(url, `${config.restUrl}/rpc/resolve_menu`);
      equal(JSON.parse(String(init?.body)), { p_table_token: "table-token" });
      return Promise.resolve(Response.json({
        business: { id: "biz", name: "Kantin", kind: "kantin" },
        table: { id: "table", label: "Meja 1", zone: null },
        payment_methods: ["tunai"],
        outlets: [{
          id: "outlet",
          name: "Warung A",
          categories: [{
            id: "category",
            name: "Makanan",
            items: [{
              id: "item",
              name: "Nasi",
              description: null,
              price: 15000,
              image_path: "biz/outlet/nasi.jpg",
            }],
          }],
        }],
      }));
    },
  );
  const res = await handle(new Request(`${base}/v1/menu/resolve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ table_token: " table-token " }),
  }));
  equal(res.status, 200);
  equal(seenAuth, null);
  const body = await res.json();
  equal(body.data.outlets[0].categories[0].items[0], {
    id: "item",
    name: "Nasi",
    description: null,
    price: 15000,
    image_url: "https://cdn.test/menu-images/biz/outlet/nasi.jpg",
  });
  equal("image_path" in body.data.outlets[0].categories[0].items[0], false);
  const bad = await handle(new Request(`${base}/v1/menu/resolve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ table_token: "x", extra: true }),
  }));
  equal(bad.status, 400);
});

Deno.test("Stage 2: SQL error messages map to specific API codes before status fallback", async () => {
  let handle = createHandler(config, () =>
    Promise.resolve(Response.json({ message: "ALREADY_EXISTS" }, { status: 409 })));
  let res = await handle(new Request(`${base}/v1/me`, { headers }));
  equal(res.status, 409);
  equal((await res.json()).error.code, "ALREADY_EXISTS");

  handle = createHandler(config, () =>
    Promise.resolve(Response.json({ message: "TABLE_NOT_FOUND" }, { status: 404 })));
  res = await handle(new Request(`${base}/v1/menu/resolve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ table_token: "x".repeat(64) }),
  }));
  equal(res.status, 404);
  equal((await res.json()).error.code, "TABLE_NOT_FOUND");

  handle = createHandler(config, () =>
    Promise.resolve(Response.json({ message: "relation does not exist" }, { status: 409 })));
  res = await handle(new Request(`${base}/v1/me`, { headers }));
  equal((await res.json()).error.code, "IDEMPOTENCY_CONFLICT");
});

Deno.test("Stage 2: staff creation uses Auth Admin, cleans up orphans, and updates ban state", async () => {
  const staffConfig = {
    ...config,
    authUrl: "https://example.test/auth/v1",
    serviceKey: "service-secret",
  };
  const userId = "00000000-0000-4000-8000-000000000009";
  const calls: Array<{ url: string; method?: string; body?: unknown; auth: string | null; apikey: string | null }> = [];
  let failLink = false;
  const handle = createHandler(staffConfig, (url, init) => {
    const text = String(url);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({
      url: text,
      method: init?.method,
      body,
      auth: new Headers(init?.headers).get("Authorization"),
      apikey: new Headers(init?.headers).get("apikey"),
    });
    if (text.endsWith("/rpc/prepare_staff_create")) {
      return Promise.resolve(Response.json({ state: "create", business_id: "biz-1" }));
    }
    if (text.endsWith("/auth/v1/admin/users")) {
      return Promise.resolve(Response.json({ id: userId }));
    }
    if (text.endsWith("/rpc/link_staff_account")) {
      return Promise.resolve(
        failLink
          ? Response.json({ message: "ALREADY_EXISTS" }, { status: 409 })
          : Response.json({
            user_id: userId,
            email: "staf@example.test",
            name: "Staf",
            outlet_id: "00000000-0000-4000-8000-000000000002",
            is_active: true,
          }),
      );
    }
    if (text.endsWith(`/auth/v1/admin/users/${userId}`)) {
      return Promise.resolve(Response.json({ id: userId }));
    }
    if (text.endsWith("/rpc/staff_target")) {
      return Promise.resolve(Response.json({
        user_id: userId,
        email: "staf@example.test",
        name: "Staf",
        outlet_id: "00000000-0000-4000-8000-000000000002",
        is_active: true,
      }));
    }
    if (text.endsWith("/rpc/set_staff_active")) {
      return Promise.resolve(Response.json({
        user_id: userId,
        email: "staf@example.test",
        name: "Staf",
        outlet_id: "00000000-0000-4000-8000-000000000002",
        is_active: (body as { p_is_active: boolean }).p_is_active,
      }));
    }
    return Promise.resolve(Response.json({ message: "UNEXPECTED" }, { status: 500 }));
  });
  const payload = JSON.stringify({
    email: " Staf@Example.test ",
    name: " Staf ",
    initial_password: "Password-1!",
    outlet_id: "00000000-0000-4000-8000-000000000002",
  });
  let res = await handle(new Request(`${base}/v1/staff`, { method: "POST", headers, body: payload }));
  equal(res.status, 200);
  const created = await res.json();
  equal(created.data.user_id, userId);
  equal("initial_password" in created.data, false);
  equal(calls.length, 3);
  equal(calls[1].url, "https://example.test/auth/v1/admin/users");
  equal(calls[1].auth, "Bearer service-secret");
  equal(calls[1].apikey, "service-secret");
  const adminBody = calls[1].body as Record<string, unknown>;
  equal(adminBody.email, "staf@example.test");
  equal(adminBody.email_confirm, true);
  equal(adminBody.app_metadata, {
    multipos_business_id: "biz-1",
    multipos_outlet_id: "00000000-0000-4000-8000-000000000002",
  });

  calls.length = 0;
  failLink = true;
  res = await handle(new Request(`${base}/v1/staff`, { method: "POST", headers, body: payload }));
  equal(res.status, 409);
  equal((await res.json()).error.code, "ALREADY_EXISTS");
  equal(calls.at(-1)?.method, "DELETE");
  equal(calls.at(-1)?.url, `https://example.test/auth/v1/admin/users/${userId}`);

  calls.length = 0;
  res = await handle(new Request(`${base}/v1/staff/${userId}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ is_active: false }),
  }));
  equal(res.status, 200);
  equal((await res.json()).data.is_active, false);
  equal((calls[1].body as { ban_duration: string }).ban_duration, "876000h");
  equal(calls[2].url, `${config.restUrl}/rpc/set_staff_active`);
  equal(calls[2].auth, headers.Authorization);
});
