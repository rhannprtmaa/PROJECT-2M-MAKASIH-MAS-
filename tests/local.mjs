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

async function call(path, token, body, expected = 200, method) {
  const headers = { apikey, "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(base + path, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers,
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  assert.ok([expected].flat().includes(res.status), `${path}: HTTP ${res.status}, expected ${expected}`);
  return res.json();
}
const patch = (path, token, body, expected = 200) => call(path, token, body, expected, "PATCH");
const post = (path, token, body, expected = 200) => call(path, token, body, expected, "POST");
async function authPassword(email, password) {
  const res = await fetch(`${base}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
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

// Stage 2: outlets, categories, and menu items.
const outletA = sa.outlet_id;
const outletB = sb.outlet_id;
const outletsPage1 = await call(`${api}/outlets?limit=1`, kantin);
assert.equal(outletsPage1.data.items.length, 1);
assert.ok(outletsPage1.data.next_cursor);
const outletsPage2 = await call(
  `${api}/outlets?limit=1&cursor=${encodeURIComponent(outletsPage1.data.next_cursor)}`,
  kantin,
);
assert.equal(outletsPage2.data.items.length, 1);
assert.notEqual(outletsPage1.data.items[0].id, outletsPage2.data.items[0].id);
await call(`${api}/outlets?limit=101`, kantin, undefined, 400);
await call(`${api}/outlets?limit=1&cursor=bad`, kantin, undefined, 400);
await call(`${api}/outlets`, a, undefined, 403);
const newOutlet = (await post(`${api}/outlets`, kantin, {
  name: "Warung C",
  description: "Baru",
  address: "Jl A",
  phone: "0812",
})).data;
assert.equal(newOutlet.name, "Warung C");
assert.equal(newOutlet.is_default, false);
assert.equal(newOutlet.is_active, true);
const editedOutlet = (await patch(`${api}/outlets/${newOutlet.id}`, kantin, {
  name: "Warung C2",
  description: null,
})).data;
assert.equal(editedOutlet.name, "Warung C2");
assert.equal(editedOutlet.description, null);
await patch(`${api}/outlets/${newOutlet.id}`, kantin, { is_default: true }, 400);
await patch(`${api}/outlets/${newOutlet.id}`, cafe, { name: "Hack" }, 404);
await post(`${api}/outlets`, cafe, { name: "Extra" }, 403);

const catA = (await post(`${api}/outlets/${outletA}/categories`, kantin, { name: "Makanan" })).data;
const catB = (await post(`${api}/outlets/${outletB}/categories`, kantin, { name: "Minuman" })).data;
assert.equal(catA.outlet_id, outletA);
const cats = await call(`${api}/outlets/${outletA}/categories`, kantin);
assert.ok(cats.data.items.some((c) => c.id === catA.id));
await post(`${api}/outlets/${outletA}/categories`, a, { name: "No" }, 403);
const renamedCat = (await patch(`${api}/categories/${catA.id}`, kantin, { name: "Makanan Berat" })).data;
assert.equal(renamedCat.name, "Makanan Berat");
await patch(`${api}/categories/${catA.id}`, cafe, { name: "Hack" }, 404);
await patch(`${api}/categories/${catA.id}`, kantin, {}, 400);

await post(`${api}/outlets/${outletA}/menu-items`, kantin, {}, 400);
const imagePath = `${k.business.id}/${outletA}/nasi.jpg`;
const itemA = (await post(`${api}/outlets/${outletA}/menu-items`, kantin, {
  category_id: catA.id,
  name: "Nasi Ayam",
  description: "Lezat",
  price: 15000,
  image_path: imagePath,
})).data;
assert.equal(itemA.price, 15000);
assert.equal(itemA.image_path, imagePath);
assert.equal(
  itemA.image_url,
  `http://127.0.0.1:54321/storage/v1/object/public/menu-images/${imagePath}`,
);
assert.equal(itemA.is_active, true);
assert.equal(itemA.is_available, true);
await post(`${api}/outlets/${outletA}/menu-items`, kantin, {
  category_id: catB.id,
  name: "Salah Outlet",
  price: 1000,
}, 400);
await post(`${api}/outlets/${outletA}/menu-items`, kantin, {
  category_id: catA.id,
  name: "Gambar Salah",
  price: 1000,
  image_path: "bad/path.jpg",
}, 400);
await post(`${api}/outlets/${outletA}/menu-items`, kantin, {
  category_id: catA.id,
  name: "Harga Minus",
  price: -1,
}, 400);
await post(`${api}/outlets/${outletA}/menu-items`, kantin, {
  category_id: catA.id,
  name: "Harga Pecahan",
  price: 1000.5,
}, 400);
const itemB = (await post(`${api}/outlets/${outletB}/menu-items`, kantin, {
  category_id: catB.id,
  name: "Es Teh",
  price: 8000,
})).data;
const itemOut = (await post(`${api}/outlets/${outletA}/menu-items`, kantin, {
  category_id: catA.id,
  name: "Habis",
  price: 5000,
})).data;
const itemArchived = (await post(`${api}/outlets/${outletA}/menu-items`, kantin, {
  category_id: catA.id,
  name: "Arsip",
  price: 5000,
  is_active: false,
})).data;
const hiddenCat = (await post(`${api}/outlets/${outletA}/categories`, kantin, { name: "Lama" })).data;
const itemHiddenCat = (await post(`${api}/outlets/${outletA}/menu-items`, kantin, {
  category_id: hiddenCat.id,
  name: "Kategori Mati",
  price: 5000,
})).data;
await patch(`${api}/categories/${hiddenCat.id}`, kantin, { is_active: false });
assert.ok(itemHiddenCat.id && itemOut.id && itemArchived.id);

const staffMenu = await call(`${api}/outlets/${outletA}/menu-items`, a);
assert.ok(staffMenu.data.items.some((item) => item.id === itemA.id));
await call(`${api}/outlets/${outletB}/menu-items`, a, undefined, 404);
await patch(`${api}/menu-items/${itemA.id}/availability`, b, { is_available: false }, 404);
assert.deepEqual(
  (await patch(`${api}/menu-items/${itemA.id}/availability`, a, { is_available: false })).data,
  { id: itemA.id, is_available: false },
);
await patch(`${api}/menu-items/${itemA.id}`, a, { price: 1 }, 403);
const repriced = (await patch(`${api}/menu-items/${itemA.id}`, kantin, {
  price: 16000,
  is_available: true,
})).data;
assert.equal(repriced.price, 16000);
assert.equal(repriced.is_available, true);
await patch(`${api}/menu-items/${itemA.id}`, kantin, { outlet_id: outletB }, 400);
await patch(`${api}/menu-items/${itemA.id}`, cafe, { price: 1 }, 404);
await patch(`${api}/menu-items/${itemOut.id}/availability`, kantin, { is_available: false });
assert.equal(itemB.image_url, null);
console.log("OK: outlet, kategori, menu, gambar, harga, dan batas akses staf.");

// Stage 2: dining tables, QR token rotation, and public menu resolve.
const table1 = (await post(`${api}/tables`, kantin, {
  label: "Meja 1",
  zone: "Lantai 1",
})).data;
assert.equal(table1.is_active, true);
assert.ok(table1.table_token.length >= 64);
const table2 = (await post(`${api}/tables`, kantin, { label: "Meja 2" })).data;
await post(`${api}/tables`, kantin, { label: "Meja 1" }, 409);
await patch(`${api}/tables/${table2.id}`, kantin, { label: "Meja 1" }, 409);
const editedTable = (await patch(`${api}/tables/${table1.id}`, kantin, {
  label: "Meja 01",
  zone: null,
})).data;
assert.equal(editedTable.label, "Meja 01");
assert.equal(editedTable.zone, null);
await call(`${api}/tables`, a, undefined, 403);
await patch(`${api}/tables/${table1.id}`, a, { label: "No" }, 403);
const tableList = await call(`${api}/tables`, kantin);
assert.ok(tableList.data.items.some((table) => table.id === table1.id));

const resolved = (await post(`${api}/menu/resolve`, null, {
  table_token: table1.table_token,
})).data;
assert.deepEqual(resolved.business, k.business);
assert.deepEqual(resolved.table, { id: table1.id, label: "Meja 01", zone: null });
assert.deepEqual(resolved.payment_methods, ["tunai"]);
const mealOutlet = resolved.outlets.find((outlet) => outlet.id === outletA);
const drinkOutlet = resolved.outlets.find((outlet) => outlet.id === outletB);
assert.ok(mealOutlet && drinkOutlet);
assert.equal(resolved.outlets.some((outlet) => outlet.id === newOutlet.id), false);
const visibleItems = mealOutlet.categories.flatMap((category) => category.items);
assert.deepEqual(visibleItems.map((item) => item.name), ["Nasi Ayam"]);
assert.equal(visibleItems[0].price, 16000);
assert.equal(
  visibleItems[0].image_url,
  `http://127.0.0.1:54321/storage/v1/object/public/menu-images/${imagePath}`,
);
assert.equal("image_path" in visibleItems[0], false);
assert.deepEqual(
  drinkOutlet.categories.flatMap((category) => category.items).map((item) => item.name),
  ["Es Teh"],
);
await patch(`${api}/tables/${table2.id}`, kantin, { is_active: false });
await post(`${api}/menu/resolve`, null, { table_token: table2.table_token }, 404);
const rotated = (await post(`${api}/tables/${table1.id}/rotate-token`, kantin)).data;
assert.notEqual(rotated.table_token, table1.table_token);
const oldToken = await post(`${api}/menu/resolve`, null, { table_token: table1.table_token }, 404);
assert.equal(oldToken.error.code, "TABLE_NOT_FOUND");
await post(`${api}/menu/resolve`, null, { table_token: rotated.table_token });
await post(`${api}/menu/resolve`, null, { table_token: "x".repeat(64) }, 404);
await post(`${api}/menu/resolve`, null, { table_token: 123 }, 400);
await call(`${api}/tables/${table1.id}/rotate-token`, kantin, undefined, 405);
console.log("OK: meja, rotasi token QR, resolve menu publik, filter aktif/tersedia.");

// Stage 2: outlet staff accounts via Auth Admin and membership linking.
const otherOutlet = (await post(`${api}/outlets`, kantin, { name: "Warung D" })).data;
const staffEmail = "staf.c@example.test";
const staffPassword = "Staf-baru-1!";
const newStaff = (await post(`${api}/staff`, kantin, {
  email: staffEmail,
  name: "Staf C",
  initial_password: staffPassword,
  outlet_id: newOutlet.id,
})).data;
assert.equal(newStaff.email, staffEmail);
assert.equal(newStaff.name, "Staf C");
assert.equal(newStaff.outlet_id, newOutlet.id);
assert.equal(newStaff.is_active, true);
assert.equal("initial_password" in newStaff, false);
const staffList = await call(`${api}/staff`, kantin);
assert.ok(staffList.data.items.some((staff) => staff.user_id === newStaff.user_id));
await post(`${api}/staff`, kantin, {
  email: staffEmail,
  name: "Duplikat",
  initial_password: "Password-1!",
  outlet_id: otherOutlet.id,
}, 409);
await post(`${api}/staff`, kantin, {
  email: "lain@example.test",
  name: "Duplikat Outlet",
  initial_password: "Password-1!",
  outlet_id: newOutlet.id,
}, 409);
const cafeOutlet = (await call(`${api}/outlets`, cafe)).data.items[0];
await post(`${api}/staff`, cafe, {
  email: "cafe.staff@example.test",
  name: "Cafe Staff",
  initial_password: "Password-1!",
  outlet_id: cafeOutlet.id,
}, 403);
await post(`${api}/staff`, kantin, {
  email: "bukan-email",
  name: "Bad",
  initial_password: "Password-1!",
  outlet_id: otherOutlet.id,
}, 400);
await post(`${api}/staff`, kantin, {
  email: "pendek@example.test",
  name: "Bad",
  initial_password: "pendek",
  outlet_id: otherOutlet.id,
}, 400);
await call(`${api}/staff`, a, undefined, 403);

const staffLogin = await authPassword(staffEmail, staffPassword);
assert.equal(staffLogin.status, 200);
const staffToken = staffLogin.body.access_token;
assert.ok(staffToken);
const staffMe = (await call(`${api}/me`, staffToken)).data;
assert.equal(staffMe.role, "staf_outlet");
assert.equal(staffMe.outlet_id, newOutlet.id);
assert.deepEqual(staffMe.business, k.business);
await call(`${api}/outlets`, staffToken, undefined, 403);
await call(`${api}/staff`, staffToken, undefined, 403);
await call(`${api}/outlets/${newOutlet.id}/menu-items`, staffToken);
await call(`${api}/outlets/${outletA}/menu-items`, staffToken, undefined, 404);
await patch(`${api}/staff/${newStaff.user_id}`, staffToken, { is_active: false }, 403);

const disabledStaff = (await patch(`${api}/staff/${newStaff.user_id}`, kantin, {
  is_active: false,
})).data;
assert.equal(disabledStaff.is_active, false);
const bannedLogin = await authPassword(staffEmail, staffPassword);
assert.notEqual(bannedLogin.status, 200);
assert.equal(bannedLogin.body?.access_token, undefined);
await call(`${api}/me`, staffToken, undefined, 403);
await call(`${api}/outlets`, staffToken, undefined, 403);
await patch(`${api}/staff/${newStaff.user_id}`, cafe, { is_active: true }, 404);
await patch(`${api}/staff/${newStaff.user_id}`, kantin, { is_active: "yes" }, 400);

const enabledStaff = (await patch(`${api}/staff/${newStaff.user_id}`, kantin, {
  is_active: true,
})).data;
assert.equal(enabledStaff.is_active, true);
const staffLoginAgain = await authPassword(staffEmail, staffPassword);
assert.equal(staffLoginAgain.status, 200);
const staffMeAgain = (await call(`${api}/me`, staffLoginAgain.body.access_token)).data;
assert.equal(staffMeAgain.role, "staf_outlet");
assert.equal(staffMeAgain.outlet_id, newOutlet.id);
console.log("OK: akun staf outlet, login, nonaktif/aktif kembali, dan isolasi peran.");
