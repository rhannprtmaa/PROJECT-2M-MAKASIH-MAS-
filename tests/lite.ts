// Isolated integration test for machines without space for the complete CLI stack.
// Uses the actual Auth and PostgREST services. Only the Storage tables and the
// gateway routing are fixtures; no hosted keys, database or volumes are used.
import { createHandler } from "../supabase/functions/pos-api/handler.ts";
import { createWebhookHandler } from "../supabase/functions/midtrans-webhook/handler.ts";
import { createReconcileHandler } from "../supabase/functions/reconcile-qris/handler.ts";

const network = `multipos-test-${crypto.randomUUID()}`;
const containers: string[] = [];
const db = `${network}-db`;
const jwt = crypto.randomUUID() + crypto.randomUUID();
const appKey = crypto.randomUUID();
const apiUrl = "http://127.0.0.1:54321";

async function docker(args: string[], input?: string, env?: Record<string, string>) {
  const child = new Deno.Command("docker", {
    args,
    env,
    stdin: input ? "piped" : "null",
    stdout: "piped",
    stderr: "inherit",
  }).spawn();
  if (input) {
    const writer = child.stdin.getWriter();
    await writer.write(new TextEncoder().encode(input));
    await writer.close();
  }
  const result = await child.output();
  if (!result.success) throw new Error(`docker ${args[0]} failed`);
  return new TextDecoder().decode(result.stdout).trim();
}

async function start(
  name: string,
  image: string,
  env: Record<string, string>,
  options: string[],
  command: string[] = [],
) {
  const id = await docker(
    [
      "run",
      "-d",
      "--network",
      network,
      "--name",
      name,
      ...options,
      ...Object.keys(env).flatMap((key) => ["-e", key]),
      image,
      ...command,
    ],
    undefined,
    env,
  );
  containers.push(id);
}

function sql(text: string) {
  return docker(["exec", "-i", db, "psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-U", "postgres"], text);
}

async function ready(name: string, port: number, path: string) {
  const address = await docker(["port", name, `${port}/tcp`]);
  const url = `http://${address}`;
  const deadline = Date.now() + 90_000;
  let status: number | undefined;
  while (Date.now() < deadline) {
    const res = await fetch(url + path, { signal: AbortSignal.timeout(4000) }).catch(() => null);
    await res?.body?.cancel();
    if (res?.ok) return url;
    status = res?.status;
    if (await docker(["inspect", "-f", "{{.State.Status}}", name]) === "exited") break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  const state = await docker([
    "inspect",
    "-f",
    "{{.State.Status}} exit={{.State.ExitCode}} OOM={{.State.OOMKilled}}",
    name,
  ]);
  throw new Error(`${name} did not become ready (${state}, HTTP ${status ?? "unreachable"})`);
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function signServiceKey(secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(encoder.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload = base64Url(encoder.encode(JSON.stringify({
    role: "service_role",
    iss: "supabase",
    iat: now,
    exp: now + 3600,
  })));
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`${header}.${payload}`));
  return `${header}.${payload}.${base64Url(new Uint8Array(signature))}`;
}

async function run() {
  await start(db, "postgres:17-alpine", { POSTGRES_PASSWORD: crypto.randomUUID() }, [
    "--tmpfs",
    "/var/lib/postgresql/data:rw,size=384m",
  ], ["-c", "shared_buffers=32MB", "-c", "max_connections=40"]);
  await docker([
    "exec",
    db,
    "timeout",
    "45",
    "sh",
    "-c",
    "until pg_isready -h 127.0.0.1 -U postgres; do sleep 1; done",
  ]);
  const authPassword = crypto.randomUUID();
  const restPassword = crypto.randomUUID();
  await sql(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create role authenticator login noinherit password '${restPassword}';
    grant anon, authenticated, service_role to authenticator;
    create schema extensions;
    create extension pgcrypto with schema extensions;
    create extension "uuid-ossp" with schema extensions;
    create user supabase_auth_admin password '${authPassword}';
    create schema auth authorization supabase_auth_admin;
    alter role supabase_auth_admin set search_path = auth, extensions;
    grant usage on schema extensions to supabase_auth_admin;
    grant usage on schema auth to anon, authenticated, service_role;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (bucket_id text references storage.buckets, name text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated;
    grant select, insert, delete on storage.objects to authenticated;
  `);

  const auth = `${network}-auth`;
  await start(auth, "public.ecr.aws/supabase/gotrue:v2.200.0", {
    GOTRUE_API_HOST: "0.0.0.0",
    GOTRUE_API_PORT: "9999",
    API_EXTERNAL_URL: `${apiUrl}/auth/v1`,
    GOTRUE_SITE_URL: "http://localhost:5173",
    GOTRUE_DB_DRIVER: "postgres",
    GOTRUE_DB_MAX_POOL_SIZE: "5",
    GOTRUE_DB_DATABASE_URL:
      `postgres://supabase_auth_admin:${authPassword}@${db}:5432/postgres?sslmode=disable`,
    GOTRUE_JWT_ADMIN_ROLES: "service_role",
    GOTRUE_JWT_AUD: "authenticated",
    GOTRUE_JWT_DEFAULT_GROUP_NAME: "authenticated",
    GOTRUE_JWT_SECRET: jwt,
    GOTRUE_EXTERNAL_EMAIL_ENABLED: "true",
    GOTRUE_MAILER_AUTOCONFIRM: "false",
  }, ["-p", "127.0.0.1::9999"]);
  const authUrl = await ready(auth, 9999, "/health");
  const files = [];
  for await (const file of Deno.readDir("supabase/migrations")) {
    if (file.name.endsWith(".sql")) files.push(file.name);
  }
  for (const file of files.sort()) {
    await sql(`begin;\n${await Deno.readTextFile(`supabase/migrations/${file}`)}\ncommit;`);
  }
  await sql(await Deno.readTextFile("supabase/seed.sql"));
  await sql(await Deno.readTextFile("tests/isolation.sql"));
  await sql(`
    insert into private.payment_connections (
      business_id, provider, environment, merchant_id, secret_ref, is_active
    )
    select distinct business_id, 'midtrans', 'sandbox', 'M-MOCK-001', 'MIDTRANS_SERVER_KEY', true
    from public.staff_accounts
    where user_id in (
      '10000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000002'
    );
  `);
  // These are fixture rows in tmpfs. Never write directly to Storage's managed tables.
  await sql(`
    begin;
    set local role authenticated;
    set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000001';
    insert into storage.objects (bucket_id, name)
      select 'menu-images', business_id || '/' || id || '/test.jpg' from public.outlets;
    do $$ begin assert (select count(*) from storage.objects) = 3; end; $$;
    set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000002';
    do $$ begin assert not exists (select from storage.objects); end; $$;
    set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000003';
    do $$
    begin
      insert into storage.objects (bucket_id, name)
        select 'menu-images', business_id || '/' || id || '/staff.png' from public.outlets;
      raise exception 'Staff image upload allowed';
    exception when insufficient_privilege then null;
    end;
    $$;
    rollback;
  `);
  console.log("OK: migrasi, seed, constraint, RLS, dan pencabutan akses staf.");

  const rest = `${network}-rest`;
  await start(rest, "public.ecr.aws/supabase/postgrest:v16.8", {
    PGRST_DB_URI: `postgres://authenticator:${restPassword}@${db}:5432/postgres?sslmode=disable`,
    PGRST_DB_SCHEMAS: "public",
    PGRST_DB_ANON_ROLE: "anon",
    PGRST_DB_POOL: "5",
    PGRST_JWT_SECRET: jwt,
  }, ["-p", "127.0.0.1::3000"]);
  const restUrl = await ready(rest, 3000, "/");
  const serviceKey = await signServiceKey(jwt);
  const mockServerKey = "mock-midtrans-server-key";
  const mockPublicBaseUrl = "https://mock.midtrans.test";
  const mockBaseUrl = `${apiUrl}/mock-midtrans`;

  type MockTx = {
    order_id: string;
    transaction_id: string;
    amount: string;
    merchant_id: string;
    status: string;
    expiry_time: string | null;
  };
  let mockTxs = new Map<string, MockTx>();
  let mockChargeRequests: Array<{ authorized: boolean; body: unknown }> = [];
  let mockChargeMode = "ok";
  let mockCancelMode = "ok";
  let mockFailStatusCalls = 0;
  let mockTxSeq = 0;
  let mockCounters = { charge: 0, status: 0, cancel: 0 };

  function mockReset() {
    mockTxs = new Map();
    mockChargeRequests = [];
    mockChargeMode = "ok";
    mockCancelMode = "ok";
    mockFailStatusCalls = 0;
    mockCounters = { charge: 0, status: 0, cancel: 0 };
  }
  function objectOf(value: unknown): Record<string, unknown> | null {
    return value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  }
  function mockTimestamp(ms: number): string {
    const shifted = new Date(ms + 7 * 3600_000);
    const pad = (value: number) => String(value).padStart(2, "0");
    return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${
      pad(shifted.getUTCDate())
    } ${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}`;
  }
  function mockAmount(value: unknown): string {
    const amount = typeof value === "number" ? value : Number(value);
    return `${Number.isFinite(amount) ? Math.trunc(amount) : 0}.00`;
  }
  function mockAuthOk(req: Request): boolean {
    return req.headers.get("Authorization") === `Basic ${btoa(`${mockServerKey}:`)}`;
  }
  function mockTxBody(tx: MockTx, status?: string): Record<string, unknown> {
    const body: Record<string, unknown> = {
      status_code: "200",
      status_message: "Success, transaction is found",
      transaction_id: tx.transaction_id,
      order_id: tx.order_id,
      gross_amount: tx.amount,
      payment_type: "qris",
      transaction_time: mockTimestamp(Date.now()),
      transaction_status: status ?? tx.status,
      fraud_status: "accept",
      currency: "IDR",
      merchant_id: tx.merchant_id,
    };
    if (tx.expiry_time !== null) body.expiry_time = tx.expiry_time;
    return body;
  }

  async function handleMock(req: Request, url: URL): Promise<Response> {
    const path = url.pathname.slice("/mock-midtrans".length);
    if (path === "/v2/charge" && req.method === "POST") {
      mockCounters.charge++;
      const mode = mockChargeMode;
      mockChargeMode = "ok";
      const body = objectOf(await req.json().catch(() => null));
      mockChargeRequests.push({ authorized: mockAuthOk(req), body });
      const details = objectOf(body?.transaction_details);
      const orderId = typeof details?.order_id === "string" ? details.order_id : "";
      const amount = mockAmount(details?.gross_amount);
      if (!orderId) {
        return Response.json({ status_code: "400", status_message: "bad order" }, { status: 400 });
      }
      if (mode === "final400") {
        return Response.json(
          { status_code: "400", status_message: "invalid transaction" },
          { status: 400 },
        );
      }
      if (mode === "error500") {
        return Response.json(
          { status_code: "500", status_message: "internal error" },
          { status: 500 },
        );
      }
      const tx: MockTx = {
        order_id: orderId,
        transaction_id: `mock-tx-${String(++mockTxSeq).padStart(4, "0")}`,
        amount,
        merchant_id: "M-MOCK-001",
        status: "pending",
        expiry_time: mode === "omit_expiry" ? null : mockTimestamp(Date.now() + 10 * 60_000),
      };
      mockTxs.set(orderId, tx);
      if (mode === "created_error500") {
        return Response.json(
          { status_code: "500", status_message: "internal error" },
          { status: 500 },
        );
      }
      if (mode === "invalid200_created") {
        return Response.json(
          { order_id: orderId, payment_type: "qris", gross_amount: amount },
          { status: 200 },
        );
      }
      const responseBody: Record<string, unknown> = {
        status_code: "201",
        status_message: "QRIS transaction is created",
        transaction_id: tx.transaction_id,
        order_id: tx.order_id,
        gross_amount: tx.amount,
        payment_type: "qris",
        transaction_time: mockTimestamp(Date.now()),
        transaction_status: "pending",
        merchant_id: tx.merchant_id,
        currency: "IDR",
      };
      if (tx.expiry_time !== null) responseBody.expiry_time = tx.expiry_time;
      if (mode !== "ok_no_actions") {
        responseBody.actions = [{
          name: "generate-qr-code-v2",
          method: "GET",
          url: `${mockPublicBaseUrl}/qr/${tx.transaction_id}`,
        }];
      }
      return Response.json(responseBody, { status: 201 });
    }
    const statusMatch = /^\/v2\/([^/]+)\/status$/.exec(path);
    if (statusMatch && req.method === "GET") {
      mockCounters.status++;
      if (mockFailStatusCalls > 0) {
        mockFailStatusCalls--;
        return Response.json(
          { status_code: "500", status_message: "status error" },
          { status: 500 },
        );
      }
      const orderId = decodeURIComponent(statusMatch[1]);
      const tx = mockTxs.get(orderId);
      if (!tx) {
        return Response.json(
          { status_code: "404", status_message: "Transaction doesn't exist." },
          { status: 404 },
        );
      }
      return Response.json(mockTxBody(tx));
    }
    const cancelMatch = /^\/v2\/([^/]+)\/cancel$/.exec(path);
    if (cancelMatch && req.method === "POST") {
      mockCounters.cancel++;
      const orderId = decodeURIComponent(cancelMatch[1]);
      const tx = mockTxs.get(orderId);
      if (!tx) {
        return Response.json(
          { status_code: "404", status_message: "Transaction doesn't exist." },
          { status: 404 },
        );
      }
      const mode = mockCancelMode;
      mockCancelMode = "ok";
      if (mode === "error500") {
        return Response.json({ status_code: "500", status_message: "cancel error" }, {
          status: 500,
        });
      }
      if (mode === "pending") return Response.json(mockTxBody(tx, "pending"));
      if (mode === "settle_race") {
        tx.status = "settlement";
        return Response.json(mockTxBody(tx, "pending"));
      }
      tx.status = "cancel";
      return Response.json(mockTxBody(tx, "cancel"));
    }
    return Response.json({ status_code: "404", status_message: "Not found" }, { status: 404 });
  }

  async function handleMockControl(req: Request): Promise<Response> {
    if (req.method === "GET") {
      return Response.json({
        next_charge_mode: mockChargeMode,
        next_cancel_mode: mockCancelMode,
        fail_status_remaining: mockFailStatusCalls,
        counters: mockCounters,
        transactions: [...mockTxs.values()],
        charge_requests: mockChargeRequests,
      });
    }
    if (req.method !== "POST") return new Response(null, { status: 405 });
    const body = objectOf(await req.json().catch(() => null));
    if (!body) return Response.json({ ok: false }, { status: 400 });
    if (body.reset === true) mockReset();
    if (typeof body.charge_mode === "string") mockChargeMode = body.charge_mode;
    if (typeof body.cancel_mode === "string") mockCancelMode = body.cancel_mode;
    if (typeof body.fail_status === "number") mockFailStatusCalls = body.fail_status;
    const setTx = objectOf(body.set_tx);
    if (setTx) {
      const ref = typeof setTx.provider_ref === "string" ? setTx.provider_ref : "";
      const tx = mockTxs.get(ref);
      if (!tx) return Response.json({ ok: false, error: "TX_NOT_FOUND" }, { status: 404 });
      if (typeof setTx.status === "string") tx.status = setTx.status;
      if (typeof setTx.expiry_minutes === "number") {
        tx.expiry_time = mockTimestamp(Date.now() + setTx.expiry_minutes * 60_000);
      } else if (setTx.expiry_minutes === null) {
        tx.expiry_time = null;
      }
      return Response.json({ ok: true, transaction: tx });
    }
    return Response.json({ ok: true });
  }

  function sqlRaw(text: string) {
    return docker(["exec", "-i", db, "psql", "-X", "-q", "-t", "-A", "-U", "postgres"], text);
  }

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  async function handleDbControl(req: Request): Promise<Response> {
    if (req.method !== "POST") return new Response(null, { status: 405 });
    const body = objectOf(await req.json().catch(() => null));
    const orderId = typeof body?.order_id === "string" ? body.order_id : "";
    if (!body || !UUID_RE.test(orderId)) return Response.json({ ok: false }, { status: 400 });
    if (body.action === "inspect") {
      const query = `select jsonb_build_object(
        'payment', (
          select jsonb_build_object(
            'id', p.id, 'order_id', p.order_id, 'business_id', p.business_id,
            'shift_id', p.shift_id, 'method', p.method, 'status', p.status, 'amount', p.amount,
            'provider_ref', p.provider_ref, 'transaction_id', p.provider_transaction_id,
            'qr_image_url', p.qr_image_url, 'expires_at', p.expires_at, 'paid_at', p.paid_at,
            'cancel_requested_at', p.cancel_requested_at, 'cancel_reason', p.cancel_reason,
            'cancel_requested_by', p.cancel_requested_by,
            'reconcile_attempts', p.reconcile_attempts,
            'next_reconcile_at', p.next_reconcile_at
          )
          from public.payments p where p.order_id = '${orderId}'
        ),
        'events', coalesce((
          select jsonb_agg(jsonb_build_object(
            'source', e.source, 'provider_status', e.provider_status, 'outcome', e.outcome
          ) order by e.received_at, e.id)
          from private.payment_events e
          join public.payments p on p.id = e.payment_id
          where p.order_id = '${orderId}'
        ), '[]'::jsonb)
      )::text;`;
      const parsed = JSON.parse(await sqlRaw(query));
      return Response.json({ ok: true, ...parsed });
    }
    if (body.action === "due") {
      const only = body.only === true;
      const prefix = only
        ? `update public.payments set next_reconcile_at = now() + interval '1 day'
           where status in ('creating', 'pending') and order_id <> '${orderId}';`
        : "";
      const update = `${prefix}
        update public.payments set next_reconcile_at = now()
        where order_id = '${orderId}' and status in ('creating', 'pending')
        returning provider_ref;`;
      const raw = await sqlRaw(update);
      return Response.json({ ok: true, updated: raw.trim().length > 0 });
    }
    return Response.json({ ok: false }, { status: 400 });
  }

  const gatewayConfig = {
    getSecret: (name: string) => name === "MIDTRANS_SERVER_KEY" ? mockServerKey : undefined,
    midtransBaseUrl: mockBaseUrl,
    midtransPublicBaseUrl: mockPublicBaseUrl,
    midtransTimeoutMs: 2000,
  };
  const handler = createHandler({
    restUrl,
    authUrl,
    apiKey: appKey,
    serviceKey,
    storagePublicUrl: `${apiUrl}/storage/v1/object/public/menu-images`,
    origins: [],
    ...gatewayConfig,
  });
  const webhookHandler = createWebhookHandler({
    restUrl,
    serviceKey,
    ...gatewayConfig,
  });
  const reconcileHandler = createReconcileHandler({
    restUrl,
    serviceKey,
    ...gatewayConfig,
    limit: 20,
    leaseSeconds: 60,
  });
  const server = Deno.serve({ hostname: "127.0.0.1", port: 54321 }, async (req) => {
    const url = new URL(req.url);
    if (
      url.pathname === "/functions/v1/midtrans-webhook" ||
      url.pathname.startsWith("/functions/v1/midtrans-webhook/")
    ) return await webhookHandler(req);
    if (
      url.pathname === "/functions/v1/reconcile-qris" ||
      url.pathname.startsWith("/functions/v1/reconcile-qris/")
    ) return await reconcileHandler(req);
    if (url.pathname === "/mock-midtrans" || url.pathname.startsWith("/mock-midtrans/")) {
      return await handleMock(req, url);
    }
    if (url.pathname.startsWith("/__test/")) {
      if (url.pathname === "/__test/mock") return await handleMockControl(req);
      if (url.pathname === "/__test/db") return await handleDbControl(req);
      return new Response(null, { status: 404 });
    }
    if (req.headers.get("apikey") !== appKey) return new Response(null, { status: 401 });
    if (url.pathname.startsWith("/functions/v1/pos-api/")) return await handler(req);
    const prefix = url.pathname.startsWith("/auth/v1/") ? "/auth/v1" : "/rest/v1";
    const target = prefix === "/auth/v1" ? authUrl : restUrl;
    return fetch(target + url.pathname.slice(prefix.length) + url.search, {
      method: req.method,
      headers: req.headers,
      body: req.body,
    });
  });
  try {
    const { success } = await new Deno.Command("node", {
      args: ["tests/local.mjs"],
      env: {
        MULTIPOS_LOCAL_KEY: appKey,
        MULTIPOS_SERVICE_KEY: serviceKey,
        MULTIPOS_MIDTRANS_KEY: mockServerKey,
      },
      stdout: "inherit",
      stderr: "inherit",
    }).spawn().status;
    if (!success) throw new Error("HTTP integration tests failed");
  } finally {
    await server.shutdown();
  }
}

await docker(["network", "create", network]);
try {
  await run();
} finally {
  if (containers.length) await docker(["rm", "-fv", ...containers]);
  await docker(["network", "rm", network]);
}
