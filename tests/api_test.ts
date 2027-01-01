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

Deno.test("Stage 3: public checkout/order-status, filters, shifts, reports, and validation", async () => {
  const calls: Array<{ path: string; body: Record<string, unknown> | null; auth: string | null }> =
    [];
  let checkoutReplay = false;
  const handle = createHandler(config, (url, init) => {
    const path = String(url);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ path, body, auth: new Headers(init?.headers).get("Authorization") });
    if (path.endsWith("/rpc/create_table_order") || path.endsWith("/rpc/create_walk_in_order")) {
      return Promise.resolve(Response.json({
        replay: checkoutReplay,
        order_token: "order-token",
        order: { id: "order" },
      }));
    }
    if (path.endsWith("/rpc/get_order_status")) {
      return Promise.resolve(Response.json({
        order: { id: "order" },
        realtime_topic: "order-watch:abc",
      }));
    }
    if (path.endsWith("/rpc/request_cashier")) {
      return Promise.resolve(Response.json({ cashier_requested_at: "2026-01-01T00:00:00Z" }));
    }
    if (path.endsWith("/rpc/list_orders")) {
      return Promise.resolve(Response.json([{ id: "a" }, { id: "b" }]));
    }
    if (path.endsWith("/rpc/get_sales_report")) {
      return Promise.resolve(Response.json({ outlet_sales: [] }));
    }
    return Promise.resolve(Response.json({ ok: true }));
  });
  const orderId = "6a1203d7-6b10-4dd8-9a12-37f272416fe4";
  const itemId = "0ba753be-bdda-4b5e-a63d-048a4197c096";
  const outletId = "01d8776e-7034-4e76-89fe-01863e09580e";
  const tableToken = "a".repeat(64);
  const checkoutBody = {
    table_token: ` ${tableToken} `,
    client_order_id: orderId,
    payment_method: "tunai",
    items: [{ menu_item_id: itemId, qty: 2 }],
  };
  const checkoutRequest = (body: unknown) =>
    new Request(`${base}/v1/orders/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  let res = await handle(checkoutRequest(checkoutBody));
  equal(res.status, 201);
  equal(res.headers.get("Cache-Control"), "no-store");
  equal(await res.json(), { data: { order_token: "order-token", order: { id: "order" } } });
  equal(calls.at(-1)?.path, `${config.restUrl}/rpc/create_table_order`);
  equal(calls.at(-1)?.auth, null);
  equal(calls.at(-1)?.body, {
    p_table_token: tableToken,
    p_client_order_id: orderId,
    p_method: "tunai",
    p_items: [{ menu_item_id: itemId, qty: 2 }],
  });
  checkoutReplay = true;
  res = await handle(checkoutRequest({ ...checkoutBody, table_token: tableToken }));
  equal(res.status, 200);
  equal(await res.json(), { data: { order_token: "order-token", order: { id: "order" } } });
  for (
    const bad of [
      {},
      { ...checkoutBody, items: [] },
      { ...checkoutBody, items: [{ menu_item_id: itemId, qty: 100 }] },
      { ...checkoutBody, payment_method: "card" },
      { ...checkoutBody, extra: true },
    ]
  ) {
    equal((await handle(checkoutRequest(bad))).status, 400);
  }

  res = await handle(new Request(`${base}/v1/order-status`, {
    headers: { "X-Order-Token": "secret-token" },
  }));
  equal(res.status, 200);
  equal(calls.at(-1)?.path, `${config.restUrl}/rpc/get_order_status`);
  equal(calls.at(-1)?.auth, null);
  equal(calls.at(-1)?.body, { p_order_token: "secret-token" });
  equal(await res.json(), {
    data: { order: { id: "order" }, realtime_topic: "order-watch:abc" },
  });
  res = await handle(new Request(`${base}/v1/order-status/request-cashier`, {
    method: "POST",
    headers: { "X-Order-Token": "secret-token" },
  }));
  equal(res.status, 200);
  equal(calls.at(-1)?.body, { p_order_token: "secret-token" });
  equal(calls.at(-1)?.auth, null);

  const walkInBody = {
    client_order_id: orderId,
    payment_method: "tunai",
    items: [{ menu_item_id: itemId, qty: 1 }],
  };
  equal(
    (await handle(new Request(`${base}/v1/orders/walk-in`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(walkInBody),
    }))).status,
    401,
  );
  res = await handle(new Request(`${base}/v1/orders/walk-in`, {
    method: "POST",
    headers,
    body: JSON.stringify(walkInBody),
  }));
  equal(res.status, 200);
  equal(calls.at(-1)?.path, `${config.restUrl}/rpc/create_walk_in_order`);
  equal(calls.at(-1)?.auth, headers.Authorization);
  equal(calls.at(-1)?.body, {
    p_client_order_id: orderId,
    p_method: "tunai",
    p_items: [{ menu_item_id: itemId, qty: 1 }],
  });

  res = await handle(new Request(
    `${base}/v1/orders?status=menunggu_bayar&payment_method=tunai&order_no=${
      encodeURIComponent("#0028")
    }&outlet_id=${outletId}&from=2026-01-01&to=2026-01-31&limit=1`,
    { headers },
  ));
  equal(res.status, 200);
  const listBody = await res.json();
  equal(listBody.data.items, [{ id: "a" }]);
  equal(typeof listBody.data.next_cursor, "string");
  equal(calls.at(-1)?.body, {
    p_status: "menunggu_bayar",
    p_payment_method: "tunai",
    p_outlet_id: outletId,
    p_from: "2026-01-01",
    p_to: "2026-01-31",
    p_order_no: 28,
    p_limit: 2,
    p_offset: 0,
  });
  for (
    const query of [
      "status=hangus",
      "payment_method=card",
      "order_no=0",
      "order_no=abc",
      "from=2026-02-30",
      "from=2026-02-01&to=2026-01-01",
      "outlet_id=bad",
    ]
  ) {
    equal((await handle(new Request(`${base}/v1/orders?${query}`, { headers }))).status, 400);
  }

  res = await handle(new Request(`${base}/v1/shifts/open`, {
    method: "POST",
    headers,
    body: JSON.stringify({ opening_cash: 50000 }),
  }));
  equal(res.status, 200);
  equal(calls.at(-1)?.path, `${config.restUrl}/rpc/open_shift`);
  equal(calls.at(-1)?.body, { p_opening_cash: 50000 });
  res = await handle(new Request(`${base}/v1/shifts/open`, {
    method: "POST",
    headers,
    body: JSON.stringify({ opening_cash: -1 }),
  }));
  equal(res.status, 400);
  res = await handle(new Request(`${base}/v1/shifts/${orderId}/close`, {
    method: "POST",
    headers,
    body: JSON.stringify({ actual_cash: 45000 }),
  }));
  equal(res.status, 200);
  equal(calls.at(-1)?.body, { p_shift_id: orderId, p_actual_cash: 45000 });

  res = await handle(new Request(`${base}/v1/reports/sales?from=2026-01-01&to=2026-01-31&outlet_id=${outletId}`, {
    headers,
  }));
  equal(res.status, 200);
  equal(calls.at(-1)?.path, `${config.restUrl}/rpc/get_sales_report`);
  equal(calls.at(-1)?.body, {
    p_from: "2026-01-01",
    p_to: "2026-01-31",
    p_outlet_id: outletId,
  });
  equal((await handle(new Request(`${base}/v1/reports/sales?from=2026-01-01`, { headers }))).status, 400);
  equal(
    (await handle(new Request(`${base}/v1/reports/sales?from=2026-02-01&to=2026-01-01`, { headers })))
      .status,
    400,
  );

  res = await handle(new Request(`${base}/v1/sub-orders/${orderId}/status`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ status: "ditolak", reason: " Stok habis " }),
  }));
  equal(res.status, 200);
  equal(calls.at(-1)?.body, {
    p_sub_order_id: orderId,
    p_status: "ditolak",
    p_reason: "Stok habis",
  });
  equal(
    (await handle(new Request(`${base}/v1/sub-orders/${orderId}/status`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ status: "hangus" }),
    }))).status,
    400,
  );
  equal(
    (await handle(new Request(`${base}/v1/orders/${orderId}/void`, {
      method: "POST",
      headers,
      body: JSON.stringify({ reason: " " }),
    }))).status,
    400,
  );
  const preflight = await handle(new Request(`${base}/v1/orders/walk-in`, {
    method: "OPTIONS",
    headers,
  }));
  equal(preflight.status, 204);
  equal(
    (preflight.headers.get("Access-Control-Allow-Headers") ?? "").includes("x-order-token"),
    true,
  );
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
