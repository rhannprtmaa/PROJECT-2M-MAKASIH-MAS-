import { createHandler } from "../supabase/functions/pos-api/handler.ts";
import { createWebhookHandler } from "../supabase/functions/midtrans-webhook/handler.ts";
import { createReconcileHandler } from "../supabase/functions/reconcile-qris/handler.ts";
import {
  computeNotificationSignature,
  parseMidtransTime,
  type PaymentContext,
  qrUrlFromPayload,
  validateChargeBody,
  validateNotification,
} from "../supabase/functions/_shared/midtrans.ts";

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

function paymentContext(overrides: Partial<PaymentContext> = {}): PaymentContext {
  return {
    payment_id: "pay-1",
    order_id: "6a1203d7-6b10-4dd8-9a12-37f272416fe4",
    business_id: "biz-1",
    provider: "midtrans",
    environment: "sandbox",
    merchant_id: "M-1",
    secret_ref: "MIDTRANS_SERVER_KEY",
    provider_ref: "MP-abc",
    amount: 40000,
    status: "creating",
    transaction_id: null,
    qr_image_url: null,
    expires_at: null,
    cancel_requested_at: null,
    cancel_reason: null,
    reconcile_attempts: 0,
    order_status: "menunggu_bayar",
    ...overrides,
  };
}

function statusPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    status_code: "200",
    status_message: "Success",
    transaction_id: "tx-1",
    order_id: "MP-abc",
    gross_amount: "40000.00",
    payment_type: "qris",
    transaction_time: "2027-01-02 09:00:00",
    transaction_status: "pending",
    currency: "IDR",
    merchant_id: "M-1",
    expiry_time: "2027-01-02 10:00:00",
    ...overrides,
  };
}

async function notificationFor(
  context: PaymentContext,
  serverKey: string,
  overrides: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const signatureOverride = overrides.signature_key;
  const fields: Record<string, unknown> = {
    order_id: context.provider_ref,
    status_code: "200",
    gross_amount: "40000.00",
    payment_type: "qris",
    merchant_id: context.merchant_id,
    currency: "IDR",
    transaction_status: "settlement",
    transaction_id: "tx-1",
    ...overrides,
  };
  const signature = typeof signatureOverride === "string"
    ? signatureOverride
    : await computeNotificationSignature(
      String(fields.order_id),
      String(fields.status_code),
      String(fields.gross_amount),
      serverKey,
    );
  return { ...fields, signature_key: signature };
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

Deno.test("Stage 4: Midtrans helpers parse fields and validate notifications and charge bodies", async () => {
  equal(parseMidtransTime("2027-01-02 10:00:00"), "2027-01-02T03:00:00.000Z");
  equal(parseMidtransTime("2027-01-02T03:00:00Z"), "2027-01-02T03:00:00.000Z");
  equal(parseMidtransTime("not-a-date"), null);

  const publicBase = "https://public.midtrans.test";
  equal(
    qrUrlFromPayload({
      actions: [
        { name: "generate-qr-code", method: "GET", url: "https://legacy.test/qr" },
        { name: "generate-qr-code-v2", method: "GET", url: "https://v2.test/qr" },
      ],
    }, publicBase, "tx-1"),
    "https://v2.test/qr",
  );
  equal(
    qrUrlFromPayload({ actions: [] }, publicBase, "tx-1"),
    "https://public.midtrans.test/v2/qris/tx-1/qr-code",
  );

  const context = paymentContext({ transaction_id: "tx-1" });
  const serverKey = "server-key";
  const valid = await notificationFor(context, serverKey);
  const checked = await validateNotification(valid, context, serverKey);
  equal(checked.ok, true);
  if (checked.ok) equal(checked.transactionStatus, "settlement");

  const badSignature = await validateNotification(
    await notificationFor(context, serverKey, { signature_key: "0".repeat(128) }),
    context,
    serverKey,
  );
  equal(badSignature.ok, false);
  const badAmount = await validateNotification(
    await notificationFor(context, serverKey, { gross_amount: "41000.00" }),
    context,
    serverKey,
  );
  equal(badAmount.ok, false);
  const badMerchant = await validateNotification(
    await notificationFor(context, serverKey, { merchant_id: "M-OTHER" }),
    context,
    serverKey,
  );
  equal(badMerchant.ok, false);
  const badTransaction = await validateNotification(
    await notificationFor(context, serverKey, { transaction_id: "other-tx" }),
    context,
    serverKey,
  );
  equal(badTransaction.ok, false);
  const badMethod = await validateNotification(
    await notificationFor(context, serverKey, { payment_type: "gopay" }),
    context,
    serverKey,
  );
  equal(badMethod.ok, false);
  const badCurrency = await validateNotification(
    await notificationFor(context, serverKey, { currency: "USD" }),
    context,
    serverKey,
  );
  equal(badCurrency.ok, false);

  const charge = validateChargeBody(statusPayload({
    status_code: "201",
    transaction_status: "pending",
  }), paymentContext());
  equal(charge.ok, true);
  if (charge.ok) equal(charge.transactionId, "tx-1");
  equal(validateChargeBody({ order_id: "MP-abc", payment_type: "qris" }, context).ok, false);
});

Deno.test("Stage 4: QRIS checkout charges once, surfaces QR, and replays without a second charge", async () => {
  const orderId = "6a1203d7-6b10-4dd8-9a12-37f272416fe4";
  const itemId = "0ba753be-bdda-4b5e-a63d-048a4197c096";
  const tableToken = "a".repeat(64);
  const clientId = "11111111-1111-4111-8111-111111111111";
  const context = paymentContext({ order_id: orderId });
  const readyOrder = {
    id: orderId,
    status: "menunggu_bayar",
    payment: {
      method: "qris",
      status: "pending",
      qr_image_url: "https://public.midtrans.test/qr/tx-1",
      expires_at: "2027-01-02T03:00:00.000Z",
    },
  };
  let replay = false;
  const calls: Array<{
    url: string;
    method?: string;
    auth: string | null;
    apikey: string | null;
    body: unknown;
  }> = [];
  const handle = createHandler({
    restUrl: config.restUrl,
    apiKey: config.apiKey,
    origins: [origin],
    serviceKey: "service-key",
    getSecret: (name) => name === "MIDTRANS_SERVER_KEY" ? "server-key" : undefined,
    midtransBaseUrl: "https://api.midtrans.test",
    midtransPublicBaseUrl: "https://public.midtrans.test",
    midtransTimeoutMs: 1000,
  }, (url, init) => {
    const text = String(url);
    const requestHeaders = new Headers(init?.headers);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({
      url: text,
      method: init?.method,
      auth: requestHeaders.get("Authorization"),
      apikey: requestHeaders.get("apikey"),
      body,
    });
    if (text.endsWith("/rpc/create_table_order")) {
      return Promise.resolve(Response.json({
        replay,
        order_token: "order-token",
        order: replay ? readyOrder : {
          id: orderId,
          status: "menunggu_bayar",
          total: 40000,
          items: [],
          payment: {
            method: "qris",
            status: "creating",
            qr_image_url: null,
            expires_at: null,
          },
          sub_orders: [],
        },
      }));
    }
    if (text.endsWith("/rpc/claim_qris_creating_payment")) {
      return Promise.resolve(Response.json(context));
    }
    if (text === "https://api.midtrans.test/v2/charge") {
      return Promise.resolve(Response.json({
        status_code: "201",
        transaction_id: "tx-1",
        order_id: "MP-abc",
        gross_amount: "40000.00",
        payment_type: "qris",
        transaction_status: "pending",
        merchant_id: "M-1",
        currency: "IDR",
        expiry_time: "2027-01-02 10:00:00",
        actions: [{
          name: "generate-qr-code-v2",
          method: "GET",
          url: "https://public.midtrans.test/qr/tx-1",
        }],
      }, { status: 201 }));
    }
    if (text === "https://api.midtrans.test/v2/MP-abc/status") {
      return Promise.resolve(Response.json(statusPayload()));
    }
    if (text.endsWith("/rpc/apply_qris_status")) {
      return Promise.resolve(Response.json({
        applied: true,
        outcome: "pending",
        order: readyOrder,
      }));
    }
    return Promise.resolve(Response.json({ message: "UNEXPECTED" }, { status: 500 }));
  });
  const checkout = () =>
    new Request(`${base}/v1/orders/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        table_token: tableToken,
        client_order_id: clientId,
        payment_method: "qris",
        items: [{ menu_item_id: itemId, qty: 2 }],
      }),
    });

  let res = await handle(checkout());
  equal(res.status, 201);
  equal(res.headers.get("Cache-Control"), "no-store");
  equal(await res.json(), { data: { order_token: "order-token", order: readyOrder } });
  equal(calls.length, 5);
  equal(calls[0].url, `${config.restUrl}/rpc/create_table_order`);
  equal(calls[0].auth, null);
  equal(calls[1].url, `${config.restUrl}/rpc/claim_qris_creating_payment`);
  equal(calls[1].auth, "Bearer service-key");
  equal(calls[1].apikey, "service-key");
  equal(calls[1].body, { p_order_id: orderId, p_lease_seconds: 120 });
  equal(calls[2].url, "https://api.midtrans.test/v2/charge");
  equal(calls[2].auth, `Basic ${btoa("server-key:")}`);
  equal(calls[2].body, {
    payment_type: "qris",
    transaction_details: { order_id: "MP-abc", gross_amount: 40000 },
    qris: { acquirer: "gopay" },
    custom_expiry: { expiry_duration: 10, unit: "minute" },
  });
  equal(calls[3].url, "https://api.midtrans.test/v2/MP-abc/status");
  equal(calls[4].url, `${config.restUrl}/rpc/apply_qris_status`);
  const applyBody = calls[4].body as {
    p_payment_id: string;
    p_observation: Record<string, unknown>;
  };
  equal(applyBody.p_payment_id, "pay-1");
  equal(applyBody.p_observation.source, "charge");
  equal(applyBody.p_observation.provider_status, "pending");
  equal(applyBody.p_observation.transaction_id, "tx-1");
  equal(applyBody.p_observation.qr_image_url, "https://public.midtrans.test/qr/tx-1");
  equal(applyBody.p_observation.expires_at, "2027-01-02T03:00:00.000Z");

  replay = true;
  calls.length = 0;
  res = await handle(checkout());
  equal(res.status, 200);
  equal(await res.json(), { data: { order_token: "order-token", order: readyOrder } });
  equal(calls.length, 1);
  equal(calls[0].url, `${config.restUrl}/rpc/create_table_order`);
});

Deno.test("Stage 4: ambiguous QRIS charge returns 202 creating and records a transient failure", async () => {
  const orderId = "6a1203d7-6b10-4dd8-9a12-37f272416fe4";
  const itemId = "0ba753be-bdda-4b5e-a63d-048a4197c096";
  const context = paymentContext({ order_id: orderId });
  const creatingOrder = {
    id: orderId,
    status: "menunggu_bayar",
    payment: { method: "qris", status: "creating", qr_image_url: null, expires_at: null },
  };
  const calls: Array<{ url: string; body: unknown }> = [];
  const handle = createHandler({
    restUrl: config.restUrl,
    apiKey: config.apiKey,
    origins: [origin],
    serviceKey: "service-key",
    getSecret: (name) => name === "MIDTRANS_SERVER_KEY" ? "server-key" : undefined,
    midtransBaseUrl: "https://api.midtrans.test",
    midtransPublicBaseUrl: "https://public.midtrans.test",
    midtransTimeoutMs: 1000,
  }, (url, init) => {
    const text = String(url);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url: text, body });
    if (text.endsWith("/rpc/create_walk_in_order")) {
      return Promise.resolve(Response.json({
        replay: false,
        order_token: "order-token",
        order: creatingOrder,
      }));
    }
    if (text.endsWith("/rpc/claim_qris_creating_payment")) {
      return Promise.resolve(Response.json(context));
    }
    if (text === "https://api.midtrans.test/v2/charge") {
      return Promise.reject(new TypeError("network down"));
    }
    if (text.endsWith("/rpc/record_qris_failure")) {
      return Promise.resolve(Response.json({
        applied: true,
        outcome: "network_error",
        order: creatingOrder,
      }));
    }
    return Promise.resolve(Response.json({ message: "UNEXPECTED" }, { status: 500 }));
  });
  const res = await handle(new Request(`${base}/v1/orders/walk-in`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      client_order_id: "11111111-1111-4111-8111-111111111111",
      payment_method: "qris",
      items: [{ menu_item_id: itemId, qty: 1 }],
    }),
  }));
  equal(res.status, 202);
  equal(await res.json(), { data: { order_token: "order-token", order: creatingOrder } });
  equal(calls.length, 4);
  equal(calls[2].url, "https://api.midtrans.test/v2/charge");
  equal(calls[3].url, `${config.restUrl}/rpc/record_qris_failure`);
  equal(calls[3].body, {
    p_payment_id: "pay-1",
    p_source: "charge",
    p_outcome: "network_error",
    p_final: false,
  });
});

Deno.test("Stage 4: QRIS void verifies cancellation, returns 202 while pending, and falls back for cash", async () => {
  const orderId = "6a1203d7-6b10-4dd8-9a12-37f272416fe4";
  const calls: Array<{ url: string; body: unknown; auth: string | null }> = [];
  let gatewayStatus = "cancel";
  let paymentStatus = "cancelled";
  let orderStatus = "dibatalkan";
  let cashFallback = false;
  const handle = createHandler({
    restUrl: config.restUrl,
    apiKey: config.apiKey,
    origins: [origin],
    serviceKey: "service-key",
    getSecret: (name) => name === "MIDTRANS_SERVER_KEY" ? "server-key" : undefined,
    midtransBaseUrl: "https://api.midtrans.test",
    midtransPublicBaseUrl: "https://public.midtrans.test",
    midtransTimeoutMs: 1000,
  }, (url, init) => {
    const text = String(url);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    const requestHeaders = new Headers(init?.headers);
    calls.push({ url: text, body, auth: requestHeaders.get("Authorization") });
    if (text.endsWith("/rpc/request_qris_cancellation")) {
      if (cashFallback) {
        return Promise.resolve(Response.json(
          { message: "PAYMENT_METHOD_UNAVAILABLE" },
          { status: 409 },
        ));
      }
      return Promise.resolve(Response.json({
        order: {
          id: orderId,
          status: "menunggu_bayar",
          payment: { method: "qris", status: "pending" },
        },
      }));
    }
    if (text.endsWith("/rpc/void_cash_order")) {
      return Promise.resolve(Response.json({ order: { id: orderId, status: "dibatalkan" } }));
    }
    if (text.endsWith("/rpc/get_qris_payment_context")) {
      return Promise.resolve(Response.json(paymentContext({
        order_id: orderId,
        status: "pending",
        transaction_id: "tx-1",
      })));
    }
    if (text === "https://api.midtrans.test/v2/MP-abc/cancel") {
      return Promise.resolve(Response.json({
        order_id: "MP-abc",
        transaction_status: gatewayStatus,
        gross_amount: "40000.00",
        payment_type: "qris",
        merchant_id: "M-1",
        currency: "IDR",
        transaction_id: "tx-1",
      }));
    }
    if (text === "https://api.midtrans.test/v2/MP-abc/status") {
      return Promise.resolve(Response.json(statusPayload({ transaction_status: gatewayStatus })));
    }
    if (text.endsWith("/rpc/apply_qris_status")) {
      return Promise.resolve(Response.json({
        applied: true,
        outcome: paymentStatus,
        order: {
          id: orderId,
          status: orderStatus,
          payment: { method: "qris", status: paymentStatus },
        },
      }));
    }
    if (text.endsWith("/rpc/get_order")) {
      return Promise.resolve(Response.json({
        order: {
          id: orderId,
          status: orderStatus,
          payment: { method: "qris", status: paymentStatus },
        },
      }));
    }
    return Promise.resolve(Response.json({ message: "UNEXPECTED" }, { status: 500 }));
  });
  const voidRequest = () =>
    new Request(`${base}/v1/orders/${orderId}/void`, {
      method: "POST",
      headers,
      body: JSON.stringify({ reason: "Salah input" }),
    });

  let res = await handle(voidRequest());
  equal(res.status, 200);
  equal((await res.json()).data.order.status, "dibatalkan");
  const requestCall = calls.find((call) => call.url.endsWith("/rpc/request_qris_cancellation"));
  equal(requestCall?.auth, headers.Authorization);
  equal(requestCall?.body, { p_order_id: orderId, p_reason: "Salah input" });
  const cancelCall = calls.find((call) => call.url.endsWith("/v2/MP-abc/cancel"));
  equal(cancelCall?.auth, `Basic ${btoa("server-key:")}`);
  const applyCall = calls.find((call) => call.url.endsWith("/rpc/apply_qris_status"));
  const applyBody = applyCall?.body as {
    p_payment_id: string;
    p_observation: Record<string, unknown>;
  };
  equal(applyBody.p_payment_id, "pay-1");
  equal(applyBody.p_observation.source, "cancel");
  equal(applyBody.p_observation.provider_status, "cancel");
  equal(applyBody.p_observation.transaction_id, "tx-1");

  gatewayStatus = "pending";
  paymentStatus = "pending";
  orderStatus = "menunggu_bayar";
  calls.length = 0;
  res = await handle(voidRequest());
  equal(res.status, 202);
  equal((await res.json()).data.order.status, "menunggu_bayar");
  equal(calls.some((call) => call.url.endsWith("/rpc/get_order")), true);

  cashFallback = true;
  calls.length = 0;
  res = await handle(voidRequest());
  equal(res.status, 200);
  equal((await res.json()).data.order.status, "dibatalkan");
  equal(calls.some((call) => call.url.endsWith("/rpc/void_cash_order")), true);
  equal(
    calls.find((call) => call.url.endsWith("/rpc/void_cash_order"))?.body,
    { p_order_id: orderId, p_reason: "Salah input" },
  );
});

Deno.test("Stage 4: Midtrans webhook verifies signature, trusts Get Status, and maps failures", async () => {
  const serverKey = "server-key";
  const signatureSecret = "signature-secret";
  let signatureRef: string | null = null;
  const context = paymentContext({ status: "pending", transaction_id: "tx-1" });
  let gatewayMode: "settlement" | "not_found" | "error500" = "settlement";
  let lookupMode: "ok" | "missing" | "error" = "ok";
  let gatewayStatusCalls = 0;
  const applyCalls: Array<{ p_payment_id: string; p_observation: Record<string, unknown> }> = [];
  const handle = createWebhookHandler({
    restUrl: config.restUrl,
    serviceKey: "service-key",
    getSecret: (name) => {
      if (name === "MIDTRANS_SERVER_KEY") return serverKey;
      if (name === signatureRef) return signatureSecret;
    },
    midtransBaseUrl: "https://api.midtrans.test",
    midtransPublicBaseUrl: "https://public.midtrans.test",
    midtransTimeoutMs: 1000,
    request: (url, init) => {
      const text = String(url);
      if (text.endsWith("/rpc/get_qris_payment_by_ref")) {
        if (lookupMode === "missing") {
          return Promise.resolve(Response.json({ message: "NOT_FOUND" }, { status: 400 }));
        }
        if (lookupMode === "error") {
          return Promise.resolve(Response.json({ message: "boom" }, { status: 500 }));
        }
        return Promise.resolve(Response.json(context));
      }
      if (text === "https://api.midtrans.test/v2/MP-abc/status") {
        gatewayStatusCalls++;
        equal(new Headers(init?.headers).get("Authorization"), `Basic ${btoa(`${serverKey}:`)}`);
        if (gatewayMode === "not_found") {
          return Promise.resolve(Response.json(
            { status_code: "404", status_message: "Transaction doesn't exist." },
            { status: 404 },
          ));
        }
        if (gatewayMode === "error500") {
          return Promise.resolve(Response.json({ status_code: "500" }, { status: 500 }));
        }
        return Promise.resolve(Response.json(statusPayload({ transaction_status: "settlement" })));
      }
      if (text.endsWith("/rpc/apply_qris_status")) {
        applyCalls.push(JSON.parse(String(init?.body)));
        return Promise.resolve(Response.json({
          applied: true,
          outcome: "paid",
          order: { id: context.order_id },
        }));
      }
      return Promise.resolve(Response.json({ message: "UNEXPECTED" }, { status: 500 }));
    },
  });
  const send = (payload: unknown) =>
    handle(new Request("http://localhost/functions/v1/midtrans-webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }));
  equal((await handle(new Request("http://localhost/functions/v1/midtrans-webhook"))).status, 405);

  const valid = await notificationFor(context, serverKey);
  let res = await send(valid);
  equal(res.status, 200);
  equal(await res.json(), { ok: true });
  equal(gatewayStatusCalls, 1);
  equal(applyCalls.length, 1);
  equal(applyCalls[0].p_payment_id, "pay-1");
  equal(applyCalls[0].p_observation.source, "webhook");
  equal(applyCalls[0].p_observation.provider_status, "settlement");
  equal(applyCalls[0].p_observation.transaction_id, "tx-1");

  res = await send(await notificationFor(context, serverKey, { signature_key: "0".repeat(128) }));
  equal(res.status, 200);
  equal(gatewayStatusCalls, 1);
  equal(applyCalls.length, 1);

  res = await send(await notificationFor(context, serverKey, { gross_amount: "41000.00" }));
  equal(res.status, 200);
  equal(gatewayStatusCalls, 1);

  res = await send(await notificationFor(context, serverKey, { transaction_id: "other-tx" }));
  equal(res.status, 200);
  equal(gatewayStatusCalls, 1);

  gatewayMode = "not_found";
  res = await send(valid);
  equal(res.status, 503);
  equal(applyCalls.length, 1);

  gatewayMode = "error500";
  res = await send(valid);
  equal(res.status, 503);
  equal(applyCalls.length, 1);

  gatewayMode = "settlement";
  lookupMode = "missing";
  const beforeLookupMissing = gatewayStatusCalls;
  res = await send(valid);
  equal(res.status, 200);
  equal(gatewayStatusCalls, beforeLookupMissing);

  lookupMode = "error";
  res = await send(valid);
  equal(res.status, 503);

  res = await handle(new Request("http://localhost/functions/v1/midtrans-webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{",
  }));
  equal(res.status, 200);

  lookupMode = "ok";
  signatureRef = "MIDTRANS_SIGNATURE_SECRET_KEY";
  const beforeSeparateSecret = gatewayStatusCalls;
  res = await send(valid);
  equal(res.status, 200);
  equal(gatewayStatusCalls, beforeSeparateSecret);
  equal(applyCalls.length, 1);

  res = await send(await notificationFor(context, signatureSecret));
  equal(res.status, 200);
  equal(gatewayStatusCalls, beforeSeparateSecret + 1);
  equal(applyCalls.length, 2);

  signatureRef = "MIDTRANS_SIGNATURE_SERVER_KEY";
  res = await send(await notificationFor(context, signatureSecret));
  equal(res.status, 200);
  equal(gatewayStatusCalls, beforeSeparateSecret + 2);
  equal(applyCalls.length, 3);
});

Deno.test("Stage 4: reconcile-qris requires the service bearer and applies due payments", async () => {
  const context = paymentContext({ status: "pending", transaction_id: "tx-1" });
  let claimFail = false;
  let claimCalls = 0;
  let applyCalls = 0;
  const handle = createReconcileHandler({
    restUrl: config.restUrl,
    serviceKey: "service-key",
    getSecret: (name) => name === "MIDTRANS_SERVER_KEY" ? "server-key" : undefined,
    midtransBaseUrl: "https://api.midtrans.test",
    midtransPublicBaseUrl: "https://public.midtrans.test",
    request: (url, init) => {
      const text = String(url);
      if (text.endsWith("/rpc/claim_qris_reconcile")) {
        claimCalls++;
        if (claimFail) {
          return Promise.resolve(Response.json({ message: "boom" }, { status: 500 }));
        }
        equal(JSON.parse(String(init?.body)), { p_limit: 20, p_lease_seconds: 60 });
        return Promise.resolve(Response.json([context]));
      }
      if (text === "https://api.midtrans.test/v2/MP-abc/status") {
        return Promise.resolve(Response.json(statusPayload({ transaction_status: "settlement" })));
      }
      if (text.endsWith("/rpc/apply_qris_status")) {
        applyCalls++;
        return Promise.resolve(Response.json({
          applied: true,
          outcome: "paid",
          order: { id: context.order_id },
        }));
      }
      return Promise.resolve(Response.json({ message: "UNEXPECTED" }, { status: 500 }));
    },
  });
  const request = (authorization?: string) =>
    new Request("http://localhost/functions/v1/reconcile-qris", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(authorization ? { Authorization: authorization } : {}),
      },
      body: "{}",
    });
  equal((await handle(new Request("http://localhost/functions/v1/reconcile-qris"))).status, 405);
  equal((await handle(request())).status, 401);
  equal((await handle(request("Bearer wrong-key"))).status, 401);
  equal(claimCalls, 0);

  let res = await handle(request("Bearer service-key"));
  equal(res.status, 200);
  equal(await res.json(), { ok: true, claimed: 1, processed: 1, completed: 1 });
  equal(claimCalls, 1);
  equal(applyCalls, 1);

  claimFail = true;
  res = await handle(request("Bearer service-key"));
  equal(res.status, 503);
});
