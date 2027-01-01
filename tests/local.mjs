// Uses the local seed only. Never send the demo password to a hosted project.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";

const base = "http://127.0.0.1:54321";
const api = "/functions/v1/pos-api/v1";
const rest = "/rest/v1";
function localKey() {
  const env = execFileSync(process.execPath, [
    "node_modules/supabase/dist/supabase.js",
    "status",
    "-o",
    "env",
  ], {
    encoding: "utf8",
  });
  return env.match(/^PUBLISHABLE_KEY="([^"]+)"/m)?.[1] ?? env.match(/^ANON_KEY="([^"]+)"/m)?.[1];
}
const apikey = process.env.MULTIPOS_LOCAL_KEY || localKey();
assert.ok(apikey, "Tidak menemukan publishable key Supabase lokal.");

async function call(path, token, body, expected = 200) {
  const headers = { apikey, "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers,
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  assert.ok([expected].flat().includes(res.status), `${path}: HTTP ${res.status}, expected ${expected}`);
  return res.json();
}

async function login(user) {
  const session = await call("/auth/v1/token?grant_type=password", null, {
    email: `${user}@example.test`,
    password: "Multipos-local-1!",
  });
  assert.ok(session.access_token);
  return session.access_token;
}

const health = await call(`${api}/health`);
assert.equal(health.data.status, "ok");
await call(`${api}/me`, null, undefined, 401);
await call(`${api}/me`, "invalid.fake.token", undefined, 401);
const [kantin, cafe, a, b, fresh] = await Promise.all(
  ["kasir.kantin", "kasir.cafe", "staf.a", "staf.b", "baru"].map(login),
);
const [k, c, sa, sb] = await Promise.all(
  [kantin, cafe, a, b].map(async (token) => (await call(`${api}/me`, token)).data),
);
assert.equal(k.role, "kasir");
assert.equal(k.business.kind, "kantin");
assert.equal(c.business.kind, "cafe");
assert.deepEqual(k.payment_methods, ["tunai"]);
assert.deepEqual(c.payment_methods, []);
assert.notEqual(k.business.id, c.business.id);
assert.deepEqual(sa.business, k.business);
assert.equal(sa.role, "staf_outlet");
assert.notEqual(sa.outlet_id, sb.outlet_id);
console.log("OK: health, JWT, login, role, profil, dan metode pembayaran.");

for (const [token, own, other] of [[kantin, k, c], [cafe, c, k]]) {
  const me = await call(`${api}/me?business_id=${other.business.id}`, token);
  assert.deepEqual(me.data, own);
  assert.deepEqual(await call(`${rest}/businesses?select=id`, token), [{ id: own.business.id }]);
  assert.deepEqual(await call(`${rest}/outlets?business_id=eq.${other.business.id}`, token), []);
  assert.deepEqual(await call(`${rest}/staff_accounts?user_id=eq.${other.user_id}`, token), []);
  await call(`${rest}/businesses`, token, { name: "Akses langsung" }, 403);
}
for (const [token, self, other] of [[a, sa, sb], [b, sb, sa]]) {
  assert.deepEqual(await call(`${rest}/outlets?select=id`, token), [{ id: self.outlet_id }]);
  assert.deepEqual(await call(`${rest}/staff_accounts?user_id=eq.${other.user_id}`, token), []);
  await call(`${api}/business/onboarding`, token, { name: "Bisnis staf" }, 403);
  await call(`${rest}/rpc/onboard_business`, token, { name: "Bisnis staf" }, 403);
}
for (const table of ["businesses", "outlets", "staff_accounts", "orders", "payments", "menu_items"]) {
  await call(`${rest}/${table}`, null, undefined, [401, 403]);
}
await call(`${rest}/rpc/onboard_business`, null, { name: "Anon" }, [401, 403, 404]);
console.log("OK: isolasi antar-bisnis, antar-outlet, larangan tulis dan akses anonim lewat REST.");

const onboard = (body, expected) => call(`${api}/business/onboarding`, fresh, body, expected);
await onboard({ name: "Uji", business_id: k.business.id }, 400);
const [first, replay] = await Promise.all([
  onboard({ name: "Uji" }),
  onboard({ name: "Uji", kind: "kantin" }),
]);
assert.deepEqual(first, replay);
assert.equal(first.data.business.kind, "kantin");
assert.deepEqual((await call(`${api}/me`, fresh)).data.business, first.data.business);
assert.deepEqual(await call(`${rest}/outlets?select=id,is_default`, fresh), [
  { id: first.data.default_outlet_id, is_default: true },
]);
assert.equal((await onboard({ name: "Uji", kind: "cafe" }, 409)).error.code, "IDEMPOTENCY_CONFLICT");
console.log("OK: onboarding paralel, satu outlet default, replay dan konflik.");
