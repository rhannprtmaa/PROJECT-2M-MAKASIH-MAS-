// Isolated integration test for machines without space for the complete CLI stack.
// Uses the actual Auth and PostgREST services. Only the Storage tables and the
// gateway routing are fixtures; no hosted keys, database or volumes are used.
import { createHandler } from "../supabase/functions/pos-api/handler.ts";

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
  const handler = createHandler({
    restUrl,
    authUrl,
    apiKey: appKey,
    serviceKey,
    storagePublicUrl: `${apiUrl}/storage/v1/object/public/menu-images`,
    origins: [],
  });
  const server = Deno.serve({ hostname: "127.0.0.1", port: 54321 }, (req) => {
    if (req.headers.get("apikey") !== appKey) return new Response(null, { status: 401 });
    const url = new URL(req.url);
    if (url.pathname.startsWith("/functions/v1/pos-api/")) return handler(req);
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
      env: { MULTIPOS_LOCAL_KEY: appKey },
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
