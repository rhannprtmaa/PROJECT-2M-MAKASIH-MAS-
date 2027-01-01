// Uses the local seed only. Never send the demo password to a hosted project.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";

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
const qrisMockAvailable = await fetch(`${base}/__test/mock`, {
  redirect: "error",
  signal: AbortSignal.timeout(5000),
}).then((res) => res.ok).catch(() => false);

async function call(path, token, body, expected = 200, method, extraHeaders = {}) {
  const headers = { apikey, "Content-Type": "application/json", ...extraHeaders };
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
assert.deepEqual(k.payment_methods, qrisMockAvailable ? ["tunai", "qris"] : ["tunai"]);
assert.deepEqual(c.payment_methods, qrisMockAvailable ? ["qris"] : []);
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
assert.deepEqual(
  resolved.payment_methods,
  qrisMockAvailable ? ["tunai", "qris"] : ["tunai"],
);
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

// Stage 3: shifts, public/cashier checkout, cash payment, sub-orders, receipt,
// dashboard, and reports.
const orderStatus = (token, expected = 200) =>
  call(`${api}/order-status`, null, undefined, expected, "GET", { "X-Order-Token": token });
const requestCashier = (token, expected = 200) =>
  call(`${api}/order-status/request-cashier`, null, undefined, expected, "POST", {
    "X-Order-Token": token,
  });
const orderLabel = (no) => `#${no < 1000 ? String(no).padStart(4, "0") : no}`;
const sortedKeys = (value) => Object.keys(value).sort();

await call(`${api}/shifts/current`, kantin);
assert.equal((await call(`${api}/shifts/current`, kantin)).data, null);
assert.deepEqual((await call(`${api}/shifts`, kantin)).data.items, []);
await call(`${api}/shifts/current`, a, undefined, 403);
await call(`${api}/shifts`, a, undefined, 403);
await post(`${api}/shifts/open`, a, { opening_cash: 1000 }, 403);

const o1Items = [
  { menu_item_id: itemA.id, qty: 2 },
  { menu_item_id: itemB.id, qty: 1 },
];
const o1Client = randomUUID();
const o1CheckoutBody = {
  table_token: rotated.table_token,
  client_order_id: o1Client,
  payment_method: "tunai",
  items: o1Items,
};
const o1Result = await post(`${api}/orders/checkout`, null, o1CheckoutBody, 201);
const o1Token = o1Result.data.order_token;
const o1 = o1Result.data.order;
assert.ok(o1Token.length >= 64);
assert.equal("order_token" in o1, false);
assert.equal(o1.order_type, "meja");
assert.equal(o1.order_label, orderLabel(o1.order_no));
assert.match(o1.order_date, /^\d{4}-\d{2}-\d{2}$/);
assert.equal(o1.status, "menunggu_bayar");
assert.deepEqual(o1.table, { id: table1.id, label: "Meja 01", zone: null });
assert.equal(o1.total, 40000);
assert.equal(o1.paid_at, null);
assert.equal(o1.cashier_requested_at, null);
assert.deepEqual(o1.items, [
  {
    outlet_id: outletA,
    outlet_name: "Warung A",
    name: "Nasi Ayam",
    qty: 2,
    unit_price: 16000,
    subtotal: 32000,
  },
  {
    outlet_id: outletB,
    outlet_name: "Warung B",
    name: "Es Teh",
    qty: 1,
    unit_price: 8000,
    subtotal: 8000,
  },
]);
assert.deepEqual(o1.payment, {
  method: "tunai",
  status: "pending",
  qr_image_url: null,
  expires_at: null,
});
assert.deepEqual(o1.sub_orders, []);

const o1Replay = await post(`${api}/orders/checkout`, null, o1CheckoutBody, 200);
assert.deepEqual(o1Replay.data, o1Result.data);
await post(`${api}/orders/checkout`, null, {
  ...o1CheckoutBody,
  items: [{ menu_item_id: itemA.id, qty: 1 }],
}, 409);
await post(`${api}/orders/checkout`, null, { ...o1CheckoutBody, payment_method: "qris" }, 409);
assert.equal(
  (await post(`${api}/orders/checkout`, null, {
    ...o1CheckoutBody,
    client_order_id: randomUUID(),
    payment_method: "qris",
  }, 409)).error.code,
  qrisMockAvailable ? "SHIFT_REQUIRED" : "PAYMENT_METHOD_UNAVAILABLE",
);
await post(`${api}/menu/resolve`, null, { table_token: rotated.table_token });

await orderStatus("x".repeat(64), 404);
await orderStatus("1234", 404);
assert.equal((await orderStatus("none", 404)).error.code, "ORDER_NOT_FOUND");
assert.equal(
  (await call(`${api}/order-status`, null, undefined, 404)).error.code,
  "ORDER_NOT_FOUND",
);
const o1PendingStatus = await orderStatus(o1Token);
assert.equal(o1PendingStatus.data.order.id, o1.id);
assert.equal("order_token" in o1PendingStatus.data, false);
assert.ok(o1PendingStatus.data.realtime_topic.startsWith("order-watch:"));
assert.equal("order_token" in o1PendingStatus.data.order, false);

const requested = await requestCashier(o1Token);
assert.equal(typeof requested.data.cashier_requested_at, "string");
const requestedAgain = await requestCashier(o1Token);
assert.equal(requestedAgain.data.cashier_requested_at, requested.data.cashier_requested_at);
await requestCashier("1234", 404);
assert.equal(
  (await call(`${api}/order-status/request-cashier`, null, undefined, 404, "POST")).error.code,
  "ORDER_NOT_FOUND",
);

await post(`${api}/orders/${o1.id}/confirm-cash-payment`, cafe, undefined, 404);
await post(`${api}/orders/${o1.id}/confirm-cash-payment`, a, undefined, 403);
await post(`${api}/orders/${o1.id}/confirm-cash-payment`, kantin, undefined, 409);
assert.equal(
  (await post(`${api}/orders/${o1.id}/confirm-cash-payment`, kantin, undefined, 409)).error.code,
  "SHIFT_REQUIRED",
);
await call(`${api}/orders/not-a-uuid`, kantin, undefined, 400);
await call(`${api}/orders/${randomUUID()}`, kantin, undefined, 404);
await call(`${api}/orders/${o1.id}`, a, undefined, 403);
await call(`${api}/orders/${o1.id}`, cafe, undefined, 404);
await call(`${api}/orders`, a, undefined, 403);
await call(`${api}/orders`, null, undefined, 401);

await post(`${api}/shifts/open`, kantin, {}, 400);
await post(`${api}/shifts/open`, kantin, { opening_cash: -1 }, 400);
await post(`${api}/shifts/open`, kantin, { opening_cash: 1.5 }, 400);
await post(`${api}/shifts/open`, kantin, { opening_cash: 9007199254740992 }, 400);
await post(`${api}/shifts/open`, kantin, { opening_cash: 50000, extra: true }, 400);
const shift1 = (await post(`${api}/shifts/open`, kantin, { opening_cash: 50000 })).data;
assert.equal(shift1.opening_cash, 50000);
assert.equal(shift1.expected_cash, 50000);
assert.equal(shift1.actual_cash, null);
assert.equal(shift1.difference, null);
assert.equal(shift1.cash_received, 0);
assert.equal(shift1.qris_received, 0);
assert.equal(shift1.paid_order_count, 0);
assert.equal(shift1.closed_at, null);
assert.equal((await post(`${api}/shifts/open`, kantin, { opening_cash: 0 }, 409)).error.code,
  "SHIFT_ALREADY_OPEN");
assert.deepEqual((await call(`${api}/shifts/current`, kantin)).data, shift1);
assert.deepEqual((await call(`${api}/shifts`, kantin)).data.items, [shift1]);
await call(`${api}/shifts/current`, null, undefined, 401);

const o1Paid = (await post(`${api}/orders/${o1.id}/confirm-cash-payment`, kantin)).data.order;
assert.equal(o1Paid.status, "lunas");
assert.ok(o1Paid.paid_at);
assert.equal(o1Paid.total, 40000);
assert.equal(o1Paid.payment.status, "paid");
assert.equal(o1Paid.payment.qr_image_url, null);
assert.equal(o1Paid.cancellation_reason, null);
assert.equal(o1Paid.cancelled_at, null);
assert.equal("order_token" in o1Paid, false);
assert.equal(o1Paid.sub_orders.length, 2);
const subO1A = o1Paid.sub_orders.find((s) => s.outlet_id === outletA);
const subO1B = o1Paid.sub_orders.find((s) => s.outlet_id === outletB);
assert.deepEqual(sortedKeys(subO1A), [
  "id", "items", "order_date", "order_label", "order_no", "order_type", "outlet_id",
  "outlet_name", "paid_at", "rejection_reason", "status", "table_label", "total", "updated_at",
]);
assert.equal(subO1A.status, "masuk");
assert.equal(subO1A.total, 32000);
assert.equal(subO1A.order_type, "meja");
assert.equal(subO1A.table_label, "Meja 01");
assert.equal(subO1A.rejection_reason, null);
assert.deepEqual(subO1A.items, [
  { name: "Nasi Ayam", qty: 2, unit_price: 16000, subtotal: 32000 },
]);
assert.equal(subO1B.total, 8000);
assert.deepEqual(subO1B.items, [
  { name: "Es Teh", qty: 1, unit_price: 8000, subtotal: 8000 },
]);
const o1PaidAgain = (await post(`${api}/orders/${o1.id}/confirm-cash-payment`, kantin)).data.order;
assert.equal(o1PaidAgain.paid_at, o1Paid.paid_at);
assert.equal(o1PaidAgain.sub_orders.length, 2);
assert.equal((await call(`${api}/shifts/current`, kantin)).data.paid_order_count, 1);
assert.equal((await call(`${api}/shifts/current`, kantin)).data.cash_received, 40000);
assert.equal((await call(`${api}/shifts/current`, kantin)).data.expected_cash, 90000);

const o1FinalStatus = await orderStatus(o1Token);
assert.equal(o1FinalStatus.data.order.status, "lunas");
assert.equal(o1FinalStatus.data.order.payment.status, "paid");
assert.equal(o1FinalStatus.data.order.cashier_requested_at, requested.data.cashier_requested_at);
assert.equal(o1FinalStatus.data.order.sub_orders.length, 2);
for (const publicSub of o1FinalStatus.data.order.sub_orders) {
  assert.deepEqual(sortedKeys(publicSub), ["id", "outlet_name", "status"]);
}
await requestCashier(o1Token, 409);

assert.deepEqual((await call(`${api}/orders/${o1.id}`, kantin)).data.order, o1Paid);
const receipt1 = (await call(`${api}/orders/${o1.id}/receipt`, kantin)).data;
assert.equal(receipt1.order_id, o1.id);
assert.equal(receipt1.business_name, "Kantin Demo");
assert.equal(receipt1.order_no, o1.order_no);
assert.equal(receipt1.order_label, orderLabel(o1.order_no));
assert.equal(receipt1.order_date, o1.order_date);
assert.equal(receipt1.order_type, "meja");
assert.deepEqual(receipt1.table, o1.table);
assert.equal(receipt1.items.length, 2);
assert.equal(receipt1.total, 40000);
assert.equal(receipt1.payment_method, "tunai");
assert.equal(receipt1.paid_at, o1Paid.paid_at);
assert.equal(receipt1.cashier_name, "Kasir Kantin");
await call(`${api}/orders/${o1.id}/receipt`, a, undefined, 403);
await call(`${api}/orders/${o1.id}/receipt`, cafe, undefined, 404);

// Outlet sub-order queues, detail, transitions, filters, and isolation.
const staffAList = await call(`${api}/outlets/${outletA}/sub-orders`, a);
assert.equal(staffAList.data.items.length, 1);
assert.equal(staffAList.data.items[0].id, subO1A.id);
await call(`${api}/outlets/${outletB}/sub-orders`, a, undefined, 404);
assert.equal((await call(`${api}/outlets/${outletB}/sub-orders`, b)).data.items[0].id, subO1B.id);
await call(`${api}/outlets/${outletA}/sub-orders`, null, undefined, 401);
await call(`${api}/outlets/not-a-uuid/sub-orders`, kantin, undefined, 400);
await call(`${api}/outlets/${cafeOutlet.id}/sub-orders`, kantin, undefined, 404);
assert.equal((await call(`${api}/sub-orders/${subO1A.id}`, a)).data.id, subO1A.id);
assert.equal((await call(`${api}/sub-orders/${subO1A.id}`, kantin)).data.id, subO1A.id);
await call(`${api}/sub-orders/${subO1A.id}`, b, undefined, 404);
await call(`${api}/sub-orders/${subO1A.id}`, cafe, undefined, 404);
await call(`${api}/sub-orders/${subO1B.id}`, a, undefined, 404);
await call(`${api}/sub-orders/not-a-uuid`, a, undefined, 400);
await patch(`${api}/sub-orders/${subO1A.id}/status`, b, { status: "diproses" }, 404);
assert.equal(
  (await patch(`${api}/sub-orders/${subO1A.id}/status`, a, { status: "siap" }, 409)).error.code,
  "INVALID_STATUS_TRANSITION",
);
await patch(`${api}/sub-orders/${subO1A.id}/status`, a, { status: "ditolak" }, 400);
await patch(`${api}/sub-orders/${subO1A.id}/status`, a, {
  status: "diproses",
  reason: "tidak boleh",
}, 400);
await patch(`${api}/sub-orders/${subO1A.id}/status`, a, { status: "hangus" }, 400);
await patch(`${api}/sub-orders/${subO1A.id}/status`, a, {
  status: "diproses",
  extra: true,
}, 400);
const subO1AProcessing = (await patch(`${api}/sub-orders/${subO1A.id}/status`, a, {
  status: "diproses",
})).data;
assert.equal(subO1AProcessing.status, "diproses");
assert.equal(subO1AProcessing.rejection_reason, null);
assert.equal((await patch(`${api}/sub-orders/${subO1A.id}/status`, a, { status: "siap" })).data.status,
  "siap");
assert.equal(
  (await patch(`${api}/sub-orders/${subO1A.id}/status`, a, { status: "selesai" })).data.status,
  "selesai",
);
assert.equal(
  (await patch(`${api}/sub-orders/${subO1A.id}/status`, a, { status: "diproses" }, 409)).error.code,
  "INVALID_STATUS_TRANSITION",
);
await patch(`${api}/sub-orders/${subO1A.id}/status`, a, {
  status: "ditolak",
  reason: "terlambat",
}, 409);
await patch(`${api}/sub-orders/${subO1B.id}/status`, b, { status: "siap" }, 409);
await patch(`${api}/sub-orders/${subO1B.id}/status`, b, { status: "ditolak", reason: "   " }, 400);
await patch(`${api}/sub-orders/${subO1B.id}/status`, b, {
  status: "ditolak",
  reason: "x".repeat(501),
}, 400);

const subListDone = await call(`${api}/outlets/${outletA}/sub-orders?status=selesai`, a);
assert.equal(subListDone.data.items.length, 1);
assert.equal(subListDone.data.items[0].id, subO1A.id);
assert.equal((await call(`${api}/outlets/${outletA}/sub-orders?status=masuk`, a)).data.items.length, 0);
assert.equal(
  (await call(`${api}/outlets/${outletA}/sub-orders?status=masuk,selesai`, a)).data.items.length,
  1,
);
assert.equal(
  (await call(`${api}/outlets/${outletA}/sub-orders?status=ditolak`, a)).data.items.length,
  0,
);
await call(`${api}/outlets/${outletA}/sub-orders?status=masuk,hangus`, a, undefined, 400);
await call(`${api}/outlets/${outletA}/sub-orders?status=`, a, undefined, 400);
const today = o1.order_date;
assert.equal(
  (await call(`${api}/outlets/${outletA}/sub-orders?from=${today}&to=${today}`, kantin)).data.items
    .length,
  1,
);
assert.equal(
  (await call(`${api}/outlets/${outletA}/sub-orders?from=2000-01-01&to=2000-01-01`, kantin)).data
    .items.length,
  0,
);
await call(`${api}/outlets/${outletA}/sub-orders?from=2026-02-30`, kantin, undefined, 400);
await call(`${api}/outlets/${outletA}/sub-orders?from=${today}&to=2000-01-01`, kantin, undefined,
  400);
await call(`${api}/outlets/${outletA}/sub-orders?limit=1&cursor=bad`, kantin, undefined, 400);

// Cashier order list, filters, and summary shape.
const orderListPaid = await call(
  `${api}/orders?status=lunas&payment_method=tunai&order_no=${o1.order_no}`,
  kantin,
);
assert.equal(orderListPaid.data.items.length, 1);
const orderRow = orderListPaid.data.items[0];
assert.equal(orderRow.id, o1.id);
assert.equal("items" in orderRow, false);
assert.equal("sub_orders" in orderRow, false);
assert.equal("order_token" in orderRow, false);
assert.deepEqual(sortedKeys(orderRow.payment), ["method", "status"]);
assert.equal(orderRow.payment.status, "paid");
assert.equal(
  (await call(
    `${api}/orders?status=lunas&payment_method=tunai&order_no=${encodeURIComponent(orderLabel(o1.order_no))}`,
    kantin,
  )).data.items[0].id,
  o1.id,
);
assert.equal(
  (await call(`${api}/orders?status=lunas&payment_method=tunai&outlet_id=${outletB}`, kantin)).data
    .items.length,
  1,
);
assert.equal(
  (await call(`${api}/orders?status=lunas&payment_method=tunai&outlet_id=${newOutlet.id}`, kantin))
    .data.items.length,
  0,
);
assert.equal(
  (await call(`${api}/orders?status=lunas&from=${today}&to=${today}`, kantin)).data.items.length,
  1,
);
assert.equal(
  (await call(`${api}/orders?status=lunas&from=2000-01-01&to=2000-01-01`, kantin)).data.items.length,
  0,
);
assert.equal((await call(`${api}/orders?status=menunggu_bayar`, kantin)).data.items.length, 0);
for (
  const query of [
    "status=hangus",
    "payment_method=card",
    "outlet_id=not-a-uuid",
    "from=2026-02-30",
    `from=${today}&to=2000-01-01`,
    "order_no=abc",
    "order_no=0",
    "limit=101",
    "cursor=bad",
  ]
) {
  await call(`${api}/orders?${query}`, kantin, undefined, 400);
}

// Void cash order and validation.
const o2Result = await post(`${api}/orders/checkout`, null, {
  table_token: rotated.table_token,
  client_order_id: randomUUID(),
  payment_method: "tunai",
  items: [{ menu_item_id: itemA.id, qty: 1 }],
}, 201);
const o2 = o2Result.data.order;
const o2Token = o2Result.data.order_token;
assert.equal(o2.order_no, o1.order_no + 1);
assert.equal(o2.total, 16000);
await call(`${api}/orders/${o2.id}/receipt`, kantin, undefined, 409);
await post(`${api}/orders/${o2.id}/void`, a, { reason: "Salah input" }, 403);
await post(`${api}/orders/${o2.id}/void`, cafe, { reason: "Salah input" }, 404);
await post(`${api}/orders/not-a-uuid/void`, kantin, { reason: "Salah input" }, 400);
await post(`${api}/orders/${randomUUID()}/void`, kantin, { reason: "Salah input" }, 404);
await post(`${api}/orders/${o2.id}/void`, kantin, {}, 400);
await post(`${api}/orders/${o2.id}/void`, kantin, { reason: "   " }, 400);
await post(`${api}/orders/${o2.id}/void`, kantin, { reason: "x".repeat(501) }, 400);
await post(`${api}/orders/${o2.id}/void`, kantin, { reason: 5 }, 400);
const o2Void = (await post(`${api}/orders/${o2.id}/void`, kantin, { reason: "Salah input" })).data
  .order;
assert.equal(o2Void.status, "dibatalkan");
assert.equal(o2Void.cancellation_reason, "Salah input");
assert.ok(o2Void.cancelled_at);
assert.equal(o2Void.paid_at, null);
assert.equal(o2Void.sub_orders.length, 0);
assert.equal(o2Void.payment.status, "cancelled");
assert.equal("order_token" in o2Void, false);
assert.equal(
  (await post(`${api}/orders/${o2.id}/void`, kantin, { reason: "Lagi" }, 409)).error.code,
  "INVALID_STATUS_TRANSITION",
);
await post(`${api}/orders/${o2.id}/confirm-cash-payment`, kantin, undefined, 409);
await requestCashier(o2Token, 409);
assert.equal((await orderStatus(o2Token)).data.order.status, "dibatalkan");
assert.equal((await call(`${api}/orders?status=dibatalkan`, kantin)).data.items[0].id, o2.id);
assert.equal((await call(`${api}/shifts/current`, kantin)).data.cash_received, 40000);
assert.equal((await call(`${api}/shifts/current`, kantin)).data.paid_order_count, 1);

// Walk-in checkout, item aggregation, and concurrent confirmation.
await post(`${api}/orders/walk-in`, a, {
  client_order_id: randomUUID(),
  payment_method: "tunai",
  items: [{ menu_item_id: itemA.id, qty: 1 }],
}, 403);
await post(`${api}/orders/walk-in`, null, {
  client_order_id: randomUUID(),
  payment_method: "tunai",
  items: [{ menu_item_id: itemA.id, qty: 1 }],
}, 401);
const cafeWalkIn = {
  client_order_id: randomUUID(),
  payment_method: "tunai",
  items: [{ menu_item_id: randomUUID(), qty: 1 }],
};
assert.equal((await post(`${api}/orders/walk-in`, cafe, cafeWalkIn, 409)).error.code,
  "PAYMENT_METHOD_UNAVAILABLE");
assert.equal(
  (await post(`${api}/orders/walk-in`, cafe, { ...cafeWalkIn, payment_method: "qris" }, 409))
    .error.code,
  qrisMockAvailable ? "SHIFT_REQUIRED" : "PAYMENT_METHOD_UNAVAILABLE",
);
const o3Client = randomUUID();
const o3Body = {
  client_order_id: o3Client,
  payment_method: "tunai",
  items: [{ menu_item_id: itemA.id, qty: 1 }, { menu_item_id: itemA.id, qty: 2 }],
};
const o3Result = await post(`${api}/orders/walk-in`, kantin, o3Body, 201);
const o3 = o3Result.data.order;
assert.equal(o3.order_type, "walk_in");
assert.equal(o3.table, null);
assert.equal(o3.order_no, o2.order_no + 1);
assert.equal(o3.total, 48000);
assert.equal(o3.items.length, 1);
assert.deepEqual(o3.items[0], {
  outlet_id: outletA,
  outlet_name: "Warung A",
  name: "Nasi Ayam",
  qty: 3,
  unit_price: 16000,
  subtotal: 48000,
});
assert.deepEqual(
  (await post(`${api}/orders/walk-in`, kantin, {
    ...o3Body,
    items: [{ menu_item_id: itemA.id, qty: 3 }],
  }, 200)).data,
  o3Result.data,
);
await post(`${api}/orders/walk-in`, kantin, {
  ...o3Body,
  items: [{ menu_item_id: itemA.id, qty: 2 }],
}, 409);
const [o3PaidA, o3PaidB] = await Promise.all([
  post(`${api}/orders/${o3.id}/confirm-cash-payment`, kantin),
  post(`${api}/orders/${o3.id}/confirm-cash-payment`, kantin),
]);
assert.equal(o3PaidA.data.order.status, "lunas");
assert.equal(o3PaidB.data.order.status, "lunas");
assert.equal(o3PaidA.data.order.paid_at, o3PaidB.data.order.paid_at);
assert.equal(o3PaidA.data.order.sub_orders.length, 1);
assert.equal(o3PaidA.data.order.sub_orders[0].outlet_id, outletA);
assert.equal(o3PaidA.data.order.sub_orders[0].order_type, "walk_in");
assert.equal(o3PaidA.data.order.sub_orders[0].table_label, null);
assert.equal(o3PaidA.data.order.sub_orders[0].total, 48000);
assert.equal((await call(`${api}/shifts/current`, kantin)).data.paid_order_count, 2);
assert.equal((await call(`${api}/shifts/current`, kantin)).data.cash_received, 88000);
assert.equal((await call(`${api}/shifts/current`, kantin)).data.expected_cash, 138000);
const receipt3 = (await call(`${api}/orders/${o3.id}/receipt`, kantin)).data;
assert.equal(receipt3.order_type, "walk_in");
assert.equal(receipt3.table, null);
assert.equal(receipt3.total, 48000);
assert.equal(receipt3.cashier_name, "Kasir Kantin");

// Checkout validation, unavailable items, price snapshots, and rejection.
const checkoutBad = [
  {},
  { ...o1CheckoutBody, table_token: 123 },
  { ...o1CheckoutBody, table_token: "x".repeat(201) },
  { ...o1CheckoutBody, client_order_id: "bad" },
  { ...o1CheckoutBody, payment_method: "card" },
  { ...o1CheckoutBody, items: [] },
  { ...o1CheckoutBody, items: Array.from({ length: 51 }, () => ({ menu_item_id: itemA.id, qty: 1 })) },
  { ...o1CheckoutBody, items: [{ menu_item_id: itemA.id, qty: 0 }] },
  { ...o1CheckoutBody, items: [{ menu_item_id: itemA.id, qty: 100 }] },
  { ...o1CheckoutBody, items: [{ menu_item_id: itemA.id, qty: 1.5 }] },
  { ...o1CheckoutBody, items: [{ menu_item_id: itemA.id, qty: "2" }] },
  { ...o1CheckoutBody, items: [{ menu_item_id: itemA.id, qty: 1, price: 1 }] },
  { ...o1CheckoutBody, items: [{ menu_item_id: "bad", qty: 1 }] },
  { ...o1CheckoutBody, extra: true },
];
for (const body of checkoutBad) {
  await post(`${api}/orders/checkout`, null, body, 400);
}
assert.equal(
  (await post(`${api}/orders/checkout`, null, {
    ...o1CheckoutBody,
    client_order_id: randomUUID(),
    table_token: "x".repeat(64),
  }, 404)).error.code,
  "TABLE_NOT_FOUND",
);
assert.equal(
  (await post(`${api}/orders/checkout`, null, {
    ...o1CheckoutBody,
    client_order_id: randomUUID(),
    items: [{ menu_item_id: itemA.id, qty: 60 }, { menu_item_id: itemA.id, qty: 60 }],
  }, 400)).error.code,
  "VALIDATION_ERROR",
);
for (const badItem of [itemOut.id, itemArchived.id, itemHiddenCat.id, randomUUID()]) {
  assert.equal(
    (await post(`${api}/orders/checkout`, null, {
      ...o1CheckoutBody,
      client_order_id: randomUUID(),
      items: [{ menu_item_id: badItem, qty: 1 }],
    }, 409)).error.code,
    "ITEM_UNAVAILABLE",
  );
}

const o4Client = randomUUID();
const o4Body = {
  table_token: rotated.table_token,
  client_order_id: o4Client,
  payment_method: "tunai",
  items: [
    { menu_item_id: itemA.id, qty: 1 },
    { menu_item_id: itemB.id, qty: 1 },
  ],
};
const o4Result = await post(`${api}/orders/checkout`, null, o4Body, 201);
const o4 = o4Result.data.order;
const o4Token = o4Result.data.order_token;
assert.equal(o4.order_no, o3.order_no + 1);
assert.equal(o4.total, 24000);
await patch(`${api}/menu-items/${itemA.id}`, kantin, { price: 17000 });
await patch(`${api}/menu-items/${itemB.id}/availability`, b, { is_available: false });
const o4Replay = await post(`${api}/orders/checkout`, null, o4Body, 200);
assert.equal(o4Replay.data.order_token, o4Token);
assert.equal(o4Replay.data.order.total, 24000);
assert.equal(o4Replay.data.order.items.find((i) => i.name === "Nasi Ayam").unit_price, 16000);
assert.equal(
  (await post(`${api}/orders/checkout`, null, {
    ...o4Body,
    client_order_id: randomUUID(),
    items: [{ menu_item_id: itemB.id, qty: 1 }],
  }, 409)).error.code,
  "ITEM_UNAVAILABLE",
);
const o4Paid = (await post(`${api}/orders/${o4.id}/confirm-cash-payment`, kantin)).data.order;
assert.equal(o4Paid.status, "lunas");
assert.equal(o4Paid.total, 24000);
assert.equal(o4Paid.sub_orders.length, 2);
await patch(`${api}/menu-items/${itemA.id}`, kantin, { price: 16000 });
await patch(`${api}/menu-items/${itemB.id}/availability`, b, { is_available: true });
const subO4B = o4Paid.sub_orders.find((s) => s.outlet_id === outletB);
await patch(`${api}/sub-orders/${subO4B.id}/status`, b, { status: "ditolak", reason: "x".repeat(501) },
  400);
const subO4Rejected = (await patch(`${api}/sub-orders/${subO4B.id}/status`, b, {
  status: "ditolak",
  reason: "Stok habis",
})).data;
assert.equal(subO4Rejected.status, "ditolak");
assert.equal(subO4Rejected.rejection_reason, "Stok habis");
assert.equal(subO4Rejected.items.length, 1);
await patch(`${api}/sub-orders/${subO4B.id}/status`, b, { status: "ditolak", reason: "Lagi" }, 409);
assert.equal(
  (await call(`${api}/outlets/${outletB}/sub-orders?status=ditolak`, b)).data.items[0].id,
  subO4B.id,
);
assert.equal(
  (await call(`${api}/outlets/${outletB}/sub-orders?status=masuk`, b)).data.items.length,
  1,
);
assert.equal((await call(`${api}/shifts/current`, kantin)).data.paid_order_count, 3);
assert.equal((await call(`${api}/shifts/current`, kantin)).data.cash_received, 112000);
assert.equal((await call(`${api}/shifts/current`, kantin)).data.expected_cash, 162000);

// Dashboard and reports reconcile paid payments, non-rejected outlet sales, and carry-over.
const dashboard1 = (await call(`${api}/dashboard`, kantin)).data;
assert.equal(dashboard1.date, today);
assert.deepEqual(dashboard1.gross_received, { cash: 112000, qris: 0 });
assert.equal(dashboard1.outlet_revenue, 104000);
assert.equal(dashboard1.order_count, 4);
assert.equal(dashboard1.unpaid_order_count, 0);
assert.deepEqual(dashboard1.active_sub_orders_by_outlet, [
  { outlet_id: outletA, outlet_name: "Warung A", count: 2 },
  { outlet_id: outletB, outlet_name: "Warung B", count: 1 },
]);
assert.deepEqual(dashboard1.unavailable_items, [
  { id: itemOut.id, name: "Habis", outlet_id: outletA },
]);
assert.deepEqual(dashboard1.active_shift, (await call(`${api}/shifts/current`, kantin)).data);
await call(`${api}/dashboard`, a, undefined, 403);
const cafeDashboard = (await call(`${api}/dashboard`, cafe)).data;
assert.deepEqual(cafeDashboard.gross_received, { cash: 0, qris: 0 });
assert.equal(cafeDashboard.outlet_revenue, 0);
assert.equal(cafeDashboard.order_count, 0);
assert.equal(cafeDashboard.unpaid_order_count, 0);
assert.equal(cafeDashboard.active_shift, null);

const reportQuery = `from=${today}&to=${today}`;
const report1 = (await call(`${api}/reports/sales?${reportQuery}`, kantin)).data;
assert.equal(report1.from, today);
assert.equal(report1.to, today);
assert.deepEqual(report1.gross_received, { cash: 112000, qris: 0 });
assert.deepEqual(report1.outlet_sales, [
  { outlet_id: outletA, outlet_name: "Warung A", revenue: 96000, sub_order_count: 3 },
  { outlet_id: outletB, outlet_name: "Warung B", revenue: 8000, sub_order_count: 1 },
]);
const reportB = (await call(`${api}/reports/sales?${reportQuery}&outlet_id=${outletB}`, kantin))
  .data;
assert.deepEqual(reportB.gross_received, { cash: 112000, qris: 0 });
assert.deepEqual(reportB.outlet_sales, [
  { outlet_id: outletB, outlet_name: "Warung B", revenue: 8000, sub_order_count: 1 },
]);
const reportEmptyOutlet = (await call(
  `${api}/reports/sales?${reportQuery}&outlet_id=${newOutlet.id}`,
  kantin,
)).data;
assert.deepEqual(reportEmptyOutlet.outlet_sales, []);
assert.deepEqual(reportEmptyOutlet.gross_received, { cash: 112000, qris: 0 });
const reportPast = (await call(`${api}/reports/sales?from=2000-01-01&to=2000-01-01`, kantin)).data;
assert.deepEqual(reportPast.gross_received, { cash: 0, qris: 0 });
assert.deepEqual(reportPast.outlet_sales, []);
const cafeReport = (await call(`${api}/reports/sales?${reportQuery}`, cafe)).data;
assert.deepEqual(cafeReport.gross_received, { cash: 0, qris: 0 });
assert.deepEqual(cafeReport.outlet_sales, []);
await call(`${api}/reports/sales?from=${today}`, kantin, undefined, 400);
await call(`${api}/reports/sales?to=${today}`, kantin, undefined, 400);
await call(`${api}/reports/sales?from=${today}&to=2000-01-01`, kantin, undefined, 400);
await call(`${api}/reports/sales?from=2026-02-30&to=${today}`, kantin, undefined, 400);
await call(`${api}/reports/sales?${reportQuery}&outlet_id=bad`, kantin, undefined, 400);
await call(`${api}/reports/sales?${reportQuery}&outlet_id=${cafeOutlet.id}`, kantin, undefined, 404);
await call(`${api}/reports/sales?${reportQuery}`, a, undefined, 403);

// Close shifts, reopen, paginate history, and require an open shift for cash.
await post(`${api}/shifts/${shift1.id}/close`, a, { actual_cash: 0 }, 403);
await post(`${api}/shifts/${shift1.id}/close`, cafe, { actual_cash: 0 }, 404);
await post(`${api}/shifts/${randomUUID()}/close`, kantin, { actual_cash: 0 }, 404);
await post(`${api}/shifts/${shift1.id}/close`, kantin, {}, 400);
await post(`${api}/shifts/${shift1.id}/close`, kantin, { actual_cash: -1 }, 400);
const closedShift1 = (await post(`${api}/shifts/${shift1.id}/close`, kantin, {
  actual_cash: 160000,
})).data;
assert.ok(closedShift1.closed_at);
assert.equal(closedShift1.opening_cash, 50000);
assert.equal(closedShift1.expected_cash, 162000);
assert.equal(closedShift1.actual_cash, 160000);
assert.equal(closedShift1.difference, -2000);
assert.equal(closedShift1.cash_received, 112000);
assert.equal(closedShift1.qris_received, 0);
assert.equal(closedShift1.paid_order_count, 3);
assert.equal((await call(`${api}/shifts/current`, kantin)).data, null);
assert.equal(
  (await post(`${api}/shifts/${shift1.id}/close`, kantin, { actual_cash: 0 }, 409)).error.code,
  "INVALID_STATUS_TRANSITION",
);
assert.equal((await call(`${api}/shifts`, kantin)).data.items[0].id, shift1.id);

const o5 = (await post(`${api}/orders/walk-in`, kantin, {
  client_order_id: randomUUID(),
  payment_method: "tunai",
  items: [{ menu_item_id: itemA.id, qty: 1 }],
}, 201)).data.order;
assert.equal(o5.order_no, o4.order_no + 1);
assert.equal(
  (await post(`${api}/orders/${o5.id}/confirm-cash-payment`, kantin, undefined, 409)).error.code,
  "SHIFT_REQUIRED",
);
assert.equal(
  (await post(`${api}/orders/${o5.id}/void`, kantin, { reason: "Shift tutup" })).data.order.status,
  "dibatalkan",
);
await post(`${api}/shifts/open`, kantin, { opening_cash: 10000 });
const shift2 = (await call(`${api}/shifts/current`, kantin)).data;
assert.notEqual(shift2.id, shift1.id);
assert.equal(shift2.expected_cash, 10000);
await post(`${api}/shifts/open`, kantin, { opening_cash: 0 }, 409);
const closedShift2 = (await post(`${api}/shifts/${shift2.id}/close`, kantin, {
  actual_cash: 9000,
})).data;
assert.equal(closedShift2.expected_cash, 10000);
assert.equal(closedShift2.actual_cash, 9000);
assert.equal(closedShift2.difference, -1000);
assert.equal((await call(`${api}/shifts/current`, kantin)).data, null);
const shifts1 = await call(`${api}/shifts?limit=1`, kantin);
assert.equal(shifts1.data.items.length, 1);
assert.ok(shifts1.data.next_cursor);
const shifts2 = await call(
  `${api}/shifts?limit=1&cursor=${encodeURIComponent(shifts1.data.next_cursor)}`,
  kantin,
);
assert.equal(shifts2.data.items.length, 1);
assert.notEqual(shifts1.data.items[0].id, shifts2.data.items[0].id);
assert.deepEqual(new Set([shifts1.data.items[0].id, shifts2.data.items[0].id]), new Set([
  shift1.id,
  shift2.id,
]));
assert.equal(shifts2.data.next_cursor, null);
assert.deepEqual((await call(`${api}/shifts`, cafe)).data.items, []);
await post(`${api}/shifts/${shift1.id}/close`, kantin, { actual_cash: 0 }, 409);

// Pending cash orders remain visible across shifts; requested orders come first.
const o6 = (await post(`${api}/orders/checkout`, null, {
  table_token: rotated.table_token,
  client_order_id: randomUUID(),
  payment_method: "tunai",
  items: [{ menu_item_id: itemA.id, qty: 1 }],
}, 201)).data;
assert.equal(o6.order.order_no, o5.order_no + 1);
const o6Requested = await requestCashier(o6.order_token);
assert.equal(typeof o6Requested.data.cashier_requested_at, "string");
const o7 = (await post(`${api}/orders/walk-in`, kantin, {
  client_order_id: randomUUID(),
  payment_method: "tunai",
  items: [{ menu_item_id: itemA.id, qty: 1 }],
}, 201)).data;
assert.equal(o7.order.order_no, o6.order.order_no + 1);
const pendingOrders = await call(
  `${api}/orders?status=menunggu_bayar&payment_method=tunai`,
  kantin,
);
assert.deepEqual(
  pendingOrders.data.items.map((row) => row.id),
  [o6.order.id, o7.order.id],
);
assert.equal(pendingOrders.data.items[0].cashier_requested_at, o6Requested.data.cashier_requested_at);
assert.equal(pendingOrders.data.items[1].cashier_requested_at, null);
assert.equal(
  (await post(`${api}/orders/${o6.order.id}/confirm-cash-payment`, kantin, undefined, 409)).error
    .code,
  "SHIFT_REQUIRED",
);
const o6Status = await orderStatus(o6.order_token);
assert.equal(o6Status.data.order.status, "menunggu_bayar");
assert.equal(o6Status.data.order.cashier_requested_at, o6Requested.data.cashier_requested_at);

const dashboard2 = (await call(`${api}/dashboard`, kantin)).data;
assert.equal(dashboard2.date, today);
assert.deepEqual(dashboard2.gross_received, { cash: 112000, qris: 0 });
assert.equal(dashboard2.outlet_revenue, 104000);
assert.equal(dashboard2.order_count, 7);
assert.equal(dashboard2.unpaid_order_count, 2);
assert.deepEqual(dashboard2.active_sub_orders_by_outlet, [
  { outlet_id: outletA, outlet_name: "Warung A", count: 2 },
  { outlet_id: outletB, outlet_name: "Warung B", count: 1 },
]);
assert.deepEqual(dashboard2.unavailable_items, [
  { id: itemOut.id, name: "Habis", outlet_id: outletA },
]);
assert.equal(dashboard2.active_shift, null);
const report2 = (await call(`${api}/reports/sales?${reportQuery}`, kantin)).data;
assert.deepEqual(report2, report1);

const pageOne = await call(`${api}/orders?limit=2`, kantin);
assert.equal(pageOne.data.items.length, 2);
assert.ok(pageOne.data.next_cursor);
const pageTwo = await call(
  `${api}/orders?limit=2&cursor=${encodeURIComponent(pageOne.data.next_cursor)}`,
  kantin,
);
assert.equal(pageTwo.data.items.length, 2);
assert.equal(
  pageTwo.data.items.some((row) => pageOne.data.items.some((first) => first.id === row.id)),
  false,
);
const filteredPage = await call(`${api}/orders?limit=1&status=lunas`, kantin);
assert.ok(filteredPage.data.next_cursor);
await call(
  `${api}/orders?limit=1&status=dibatalkan&cursor=${encodeURIComponent(filteredPage.data.next_cursor)}`,
  kantin,
  undefined,
  400,
);
console.log("OK: shift, checkout, tunai, sub-order, struk, dashboard, dan laporan Tahap 3.");

if (!qrisMockAvailable) {
  console.log("SKIP: skenario QRIS end-to-end memakai mock gateway di npm run test:lite.");
} else {
await (async () => {
// Stage 4: Midtrans QRIS against the local mock gateway.
const midtransKey = process.env.MULTIPOS_MIDTRANS_KEY;
const serviceKey = process.env.MULTIPOS_SERVICE_KEY;
assert.ok(midtransKey && serviceKey, "Variabel uji QRIS belum tersedia.");
async function rawCall(path, { method = "POST", body, headers = {} } = {}) {
  const init = {
    method,
    headers: { ...headers },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  };
  if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = typeof body === "string" ? body : JSON.stringify(body);
  }
  const res = await fetch(base + path, init);
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, body: json, text };
}
const mockGet = () => rawCall("/__test/mock", { method: "GET" });
async function mockSet(body) {
  const result = await rawCall("/__test/mock", { body });
  assert.equal(result.status, 200, `mock control: ${result.text}`);
  return result.body;
}
async function inspectPayment(orderId) {
  const result = await rawCall("/__test/db", { body: { order_id: orderId, action: "inspect" } });
  assert.equal(result.status, 200, `db inspect: ${result.text}`);
  return result.body;
}
async function makeDue(orderId, only = true) {
  const result = await rawCall("/__test/db", { body: { order_id: orderId, action: "due", only } });
  assert.equal(result.status, 200, `db due: ${result.text}`);
  assert.equal(result.body.updated, true);
}
function signMidtrans(orderId, statusCode, grossAmount, key = midtransKey) {
  return createHash("sha512")
    .update(`${orderId}${statusCode}${grossAmount}${key}`)
    .digest("hex");
}
function notification(orderId, overrides = {}) {
  const { signature_key: fixedSignature, signing_key: signingKey, gross_amount, ...rest } =
    overrides;
  const fields = {
    order_id: orderId,
    status_code: "200",
    gross_amount: String(gross_amount ?? "16000.00"),
    payment_type: "qris",
    merchant_id: "M-MOCK-001",
    currency: "IDR",
    transaction_status: "settlement",
    ...rest,
  };
  const signature = fixedSignature ?? signMidtrans(
    fields.order_id,
    fields.status_code,
    fields.gross_amount,
    signingKey ?? midtransKey,
  );
  return { ...fields, signature_key: signature };
}
const sendWebhook = (payload) => rawCall("/functions/v1/midtrans-webhook", { body: payload });
const sendReconcile = (token) =>
  rawCall("/functions/v1/reconcile-qris", {
    body: {},
    headers: token === undefined ? {} : { Authorization: `Bearer ${token}` },
  });
const getOrder = async (id, token = kantin) => (await call(`${api}/orders/${id}`, token)).data.order;
const shiftsFor = async (token) => (await call(`${api}/shifts?limit=50`, token)).data.items;

await mockSet({ reset: true });
const shift3 = (await post(`${api}/shifts/open`, kantin, { opening_cash: 5000 })).data;
assert.equal(shift3.qris_received, 0);
assert.equal(shift3.paid_order_count, 0);

// A final charge rejection fails the payment and cancels the order immediately.
await mockSet({ charge_mode: "final400" });
const qFailBody = {
  client_order_id: randomUUID(),
  payment_method: "qris",
  items: [{ menu_item_id: itemA.id, qty: 1 }],
};
const qFailRes = await post(`${api}/orders/walk-in`, kantin, qFailBody, 201);
const qFail = qFailRes.data.order;
assert.equal(qFail.status, "dibatalkan");
assert.equal(qFail.payment.status, "failed");
assert.equal(qFail.payment.qr_image_url, null);
const qFailDetail = await getOrder(qFail.id);
assert.equal(qFailDetail.cancellation_reason, "Tagihan QRIS gagal dibuat.");
assert.ok(qFailDetail.cancelled_at);
const qFailDb = await inspectPayment(qFail.id);
assert.equal(qFailDb.payment.status, "failed");
assert.equal(qFailDb.payment.shift_id, shift3.id);
assert.match(qFailDb.payment.provider_ref, /^MP-[0-9a-f]{32}$/);
assert.equal(qFailDb.payment.next_reconcile_at, null);
assert.deepEqual(qFailDb.events, [
  { source: "charge", provider_status: "rejected", outcome: "rejected" },
]);
assert.equal((await mockGet()).body.counters.charge, 1);
const qFailReplay = await post(`${api}/orders/walk-in`, kantin, qFailBody, 200);
assert.equal(qFailReplay.data.order.id, qFail.id);
assert.equal(qFailReplay.data.order.payment.status, "failed");
assert.equal((await mockGet()).body.counters.charge, 1);
assert.equal((await orderStatus(qFailRes.data.order_token)).data.order.status, "dibatalkan");
assert.equal((await call(`${api}/shifts/current`, kantin)).data.qris_received, 0);
assert.equal((await call(`${api}/shifts/current`, kantin)).data.paid_order_count, 0);

// Happy path: pending QRIS bill, verification of charge payload, replay, and QR display.
await mockSet({ reset: true });
const qHappyBody = {
  table_token: rotated.table_token,
  client_order_id: randomUUID(),
  payment_method: "qris",
  items: [{ menu_item_id: itemA.id, qty: 2 }, { menu_item_id: itemB.id, qty: 1 }],
};
const qHappyRes = await post(`${api}/orders/checkout`, null, qHappyBody, 201);
const qHappy = qHappyRes.data.order;
assert.equal(qHappy.status, "menunggu_bayar");
assert.equal(qHappy.total, 40000);
assert.equal(qHappy.payment.method, "qris");
assert.equal(qHappy.payment.status, "pending");
assert.match(qHappy.payment.qr_image_url, /^https:\/\/mock\.midtrans\.test\/qr\/mock-tx-\d{4}$/);
assert.equal(typeof qHappy.payment.expires_at, "string");
assert.ok(
  Math.abs(Date.parse(qHappy.payment.expires_at) - (Date.now() + 10 * 60_000)) < 120_000,
);
const qHappyDb = await inspectPayment(qHappy.id);
const qHappyRef = qHappyDb.payment.provider_ref;
const qHappyTx = qHappyDb.payment.transaction_id;
assert.match(qHappyTx, /^mock-tx-\d{4}$/);
assert.equal(qHappyDb.payment.method, "qris");
assert.equal(qHappyDb.payment.amount, 40000);
assert.equal(qHappyDb.payment.shift_id, shift3.id);
assert.equal(qHappyDb.payment.qr_image_url, qHappy.payment.qr_image_url);
assert.equal(qHappyDb.payment.expires_at, qHappy.payment.expires_at);
assert.equal(qHappyDb.payment.cancel_requested_at, null);
assert.equal(qHappyDb.payment.reconcile_attempts, 0);
assert.equal(typeof qHappyDb.payment.next_reconcile_at, "string");
assert.deepEqual(qHappyDb.events, [
  { source: "charge", provider_status: "pending", outcome: "pending" },
]);
const mockHappy = (await mockGet()).body;
assert.equal(mockHappy.counters.charge, 1);
assert.equal(mockHappy.counters.status, 1);
assert.equal(mockHappy.counters.cancel, 0);
assert.equal(mockHappy.charge_requests.length, 1);
assert.equal(mockHappy.charge_requests[0].authorized, true);
assert.deepEqual(mockHappy.charge_requests[0].body, {
  payment_type: "qris",
  transaction_details: { order_id: qHappyRef, gross_amount: 40000 },
  qris: { acquirer: "gopay" },
  custom_expiry: { expiry_duration: 10, unit: "minute" },
});
const qHappyReplay = await post(`${api}/orders/checkout`, null, qHappyBody, 200);
assert.deepEqual(qHappyReplay.data, qHappyRes.data);
assert.equal((await mockGet()).body.counters.charge, 1);
const qHappyToken = qHappyRes.data.order_token;
const qHappyStatus = await orderStatus(qHappyToken);
assert.deepEqual(qHappyStatus.data.order, qHappy);
assert.ok(qHappyStatus.data.realtime_topic.startsWith("order-watch:"));

// Webhook verification rejects invalid notifications without touching state.
assert.equal((await rawCall("/functions/v1/midtrans-webhook", { method: "GET" })).status, 405);
assert.equal((await rawCall("/functions/v1/midtrans-webhook", { body: "" })).status, 200);
assert.equal((await rawCall("/functions/v1/midtrans-webhook", { body: "{" })).status, 200);
const unknownRefHook = await sendWebhook(notification(`MP-${"0".repeat(32)}`, {
  transaction_id: "mock-tx-unknown",
  gross_amount: "40000.00",
}));
assert.equal(unknownRefHook.status, 200);
const invalidHooks = [
  notification(qHappyRef, {
    transaction_id: qHappyTx,
    gross_amount: "40000.00",
    signature_key: "0".repeat(128),
  }),
  notification(qHappyRef, {
    transaction_id: qHappyTx,
    gross_amount: "40000.00",
    signing_key: "wrong-server-key",
  }),
  notification(qHappyRef, {
    transaction_id: qHappyTx,
    gross_amount: "41000.00",
  }),
  notification(qHappyRef, {
    transaction_id: qHappyTx,
    gross_amount: "40000.00",
    merchant_id: "M-OTHER",
  }),
  notification(qHappyRef, {
    transaction_id: qHappyTx,
    gross_amount: "40000.00",
    payment_type: "gopay",
  }),
  notification(qHappyRef, {
    transaction_id: qHappyTx,
    gross_amount: "40000.00",
    currency: "USD",
  }),
  notification(qHappyRef, {
    transaction_id: "other-transaction",
    gross_amount: "40000.00",
  }),
];
for (const payload of invalidHooks) {
  const result = await sendWebhook(payload);
  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
}
const qHappyAfterInvalid = await inspectPayment(qHappy.id);
assert.equal(qHappyAfterInvalid.payment.status, "pending");
assert.equal(qHappyAfterInvalid.payment.qr_image_url, qHappyDb.payment.qr_image_url);
assert.equal(qHappyAfterInvalid.payment.next_reconcile_at, qHappyDb.payment.next_reconcile_at);
assert.deepEqual(qHappyAfterInvalid.events, qHappyDb.events);
assert.equal((await mockGet()).body.transactions.length, 1);

// A transient status lookup failure asks Midtrans to retry.
await mockSet({ fail_status: 1 });
const transientHook = await sendWebhook(notification(qHappyRef, {
  transaction_id: qHappyTx,
  transaction_status: "settlement",
  gross_amount: "40000.00",
}));
assert.equal(transientHook.status, 503);
assert.equal(transientHook.body.ok, false);
const qHappyAfterTransient = await inspectPayment(qHappy.id);
assert.equal(qHappyAfterTransient.payment.status, "pending");
assert.deepEqual(qHappyAfterTransient.events, qHappyDb.events);

// Pending notification, then authoritative settlement, duplicates, stale notices, and conflict.
const pendingHook = await sendWebhook(notification(qHappyRef, {
  transaction_id: qHappyTx,
  transaction_status: "pending",
  status_code: "201",
  gross_amount: "40000.00",
}));
assert.equal(pendingHook.status, 200);
const qHappyAfterPending = await inspectPayment(qHappy.id);
assert.equal(qHappyAfterPending.payment.status, "pending");
assert.equal(qHappyAfterPending.payment.qr_image_url, qHappy.payment.qr_image_url);
assert.deepEqual(qHappyAfterPending.events.at(-1), {
  source: "webhook",
  provider_status: "pending",
  outcome: "pending",
});
await mockSet({ set_tx: { provider_ref: qHappyRef, status: "settlement" } });
const settleHook = await sendWebhook(notification(qHappyRef, {
  transaction_id: qHappyTx,
  transaction_status: "settlement",
  gross_amount: "40000.00",
}));
assert.equal(settleHook.status, 200);
const qHappyAfterSettle = await inspectPayment(qHappy.id);
assert.equal(qHappyAfterSettle.payment.status, "paid");
assert.equal(typeof qHappyAfterSettle.payment.paid_at, "string");
assert.equal(qHappyAfterSettle.payment.next_reconcile_at, null);
assert.deepEqual(qHappyAfterSettle.events.at(-1), {
  source: "webhook",
  provider_status: "settlement",
  outcome: "paid",
});
const qHappyDetail = await getOrder(qHappy.id);
assert.equal(qHappyDetail.status, "lunas");
assert.ok(qHappyDetail.paid_at);
assert.equal(qHappyDetail.sub_orders.length, 2);
const qHappySubA = qHappyDetail.sub_orders.find((sub) => sub.outlet_id === outletA);
const qHappySubB = qHappyDetail.sub_orders.find((sub) => sub.outlet_id === outletB);
assert.equal(qHappySubA.total, 32000);
assert.equal(qHappySubB.total, 8000);
assert.equal(qHappySubB.status, "masuk");
const qHappyPaidStatus = await orderStatus(qHappyToken);
assert.equal(qHappyPaidStatus.data.order.status, "lunas");
assert.equal(qHappyPaidStatus.data.order.payment.status, "paid");
assert.equal(qHappyPaidStatus.data.order.sub_orders.length, 2);
for (const sub of qHappyPaidStatus.data.order.sub_orders) {
  assert.deepEqual(sortedKeys(sub), ["id", "outlet_name", "status"]);
}
const qHappyReceipt = (await call(`${api}/orders/${qHappy.id}/receipt`, kantin)).data;
assert.equal(qHappyReceipt.payment_method, "qris");
assert.equal(qHappyReceipt.cashier_name, null);
assert.equal(qHappyReceipt.total, 40000);
assert.equal(qHappyReceipt.paid_at, qHappyDetail.paid_at);

const duplicateSettle = await sendWebhook(notification(qHappyRef, {
  transaction_id: qHappyTx,
  transaction_status: "settlement",
  gross_amount: "40000.00",
}));
assert.equal(duplicateSettle.status, 200);
const qHappyAfterDuplicate = await inspectPayment(qHappy.id);
assert.equal(qHappyAfterDuplicate.payment.status, "paid");
assert.equal(qHappyAfterDuplicate.payment.paid_at, qHappyAfterSettle.payment.paid_at);
assert.deepEqual(qHappyAfterDuplicate.events.at(-1), {
  source: "webhook",
  provider_status: "settlement",
  outcome: "noop",
});
assert.equal((await getOrder(qHappy.id)).sub_orders.length, 2);

const stalePending = await sendWebhook(notification(qHappyRef, {
  transaction_id: qHappyTx,
  transaction_status: "pending",
  status_code: "201",
  gross_amount: "40000.00",
}));
assert.equal(stalePending.status, 200);
const staleExpire = await sendWebhook(notification(qHappyRef, {
  transaction_id: qHappyTx,
  transaction_status: "expire",
  status_code: "407",
  gross_amount: "40000.00",
}));
assert.equal(staleExpire.status, 200);
const qHappyAfterStale = await inspectPayment(qHappy.id);
assert.equal(qHappyAfterStale.payment.status, "paid");
assert.equal(qHappyAfterStale.payment.paid_at, qHappyAfterSettle.payment.paid_at);
assert.deepEqual(qHappyAfterStale.events.at(-1), {
  source: "webhook",
  provider_status: "settlement",
  outcome: "noop",
});
await mockSet({ set_tx: { provider_ref: qHappyRef, status: "expire" } });
const conflictHook = await sendWebhook(notification(qHappyRef, {
  transaction_id: qHappyTx,
  transaction_status: "expire",
  status_code: "407",
  gross_amount: "40000.00",
}));
assert.equal(conflictHook.status, 200);
const qHappyAfterConflict = await inspectPayment(qHappy.id);
assert.equal(qHappyAfterConflict.payment.status, "paid");
assert.equal(qHappyAfterConflict.payment.paid_at, qHappyAfterSettle.payment.paid_at);
assert.deepEqual(qHappyAfterConflict.events.at(-1), {
  source: "webhook",
  provider_status: "expire",
  outcome: "conflict",
});
assert.equal((await getOrder(qHappy.id)).status, "lunas");

// Shift summary, dashboard, reports, and rejection of a paid sub-order.
const shift3Paid = (await call(`${api}/shifts/current`, kantin)).data;
assert.equal(shift3Paid.id, shift3.id);
assert.equal(shift3Paid.cash_received, 0);
assert.equal(shift3Paid.qris_received, 40000);
assert.equal(shift3Paid.paid_order_count, 1);
assert.equal(shift3Paid.expected_cash, 5000);
assert.equal(shift3Paid.actual_cash, null);
const dashQris1 = (await call(`${api}/dashboard`, kantin)).data;
assert.equal(dashQris1.date, today);
assert.deepEqual(dashQris1.gross_received, { cash: 112000, qris: 40000 });
assert.equal(dashQris1.outlet_revenue, 144000);
assert.equal(dashQris1.unpaid_order_count, 2);
assert.deepEqual(dashQris1.active_shift, shift3Paid);
const reportQris1 = (await call(`${api}/reports/sales?${reportQuery}`, kantin)).data;
assert.deepEqual(reportQris1.gross_received, { cash: 112000, qris: 40000 });
assert.deepEqual(reportQris1.outlet_sales, [
  { outlet_id: outletA, outlet_name: "Warung A", revenue: 128000, sub_order_count: 4 },
  { outlet_id: outletB, outlet_name: "Warung B", revenue: 16000, sub_order_count: 2 },
]);
const rejectedQrisSub = (await patch(`${api}/sub-orders/${qHappySubB.id}/status`, b, {
  status: "ditolak",
  reason: "Stok habis",
})).data;
assert.equal(rejectedQrisSub.status, "ditolak");
const reportQris2 = (await call(`${api}/reports/sales?${reportQuery}`, kantin)).data;
assert.deepEqual(reportQris2.gross_received, { cash: 112000, qris: 40000 });
assert.deepEqual(reportQris2.outlet_sales, [
  { outlet_id: outletA, outlet_name: "Warung A", revenue: 128000, sub_order_count: 4 },
  { outlet_id: outletB, outlet_name: "Warung B", revenue: 8000, sub_order_count: 1 },
]);
assert.equal((await call(`${api}/dashboard`, kantin)).data.outlet_revenue, 136000);

// Late settlement stays on the closed shift and updates QRIS totals.
await mockSet({ reset: true });
const qLateRes = await post(`${api}/orders/walk-in`, kantin, {
  client_order_id: randomUUID(),
  payment_method: "qris",
  items: [{ menu_item_id: itemA.id, qty: 1 }],
}, 201);
const qLate = qLateRes.data.order;
assert.equal(qLate.payment.status, "pending");
assert.match(qLate.payment.qr_image_url, /^https:\/\/mock\.midtrans\.test\/qr\//);
const qLateDb = await inspectPayment(qLate.id);
const qLateRef = qLateDb.payment.provider_ref;
const qLateTx = qLateDb.payment.transaction_id;
assert.equal(qLateDb.payment.shift_id, shift3.id);
const closedShift3 = (await post(`${api}/shifts/${shift3.id}/close`, kantin, {
  actual_cash: 5000,
})).data;
assert.ok(closedShift3.closed_at);
assert.equal(closedShift3.cash_received, 0);
assert.equal(closedShift3.qris_received, 40000);
assert.equal(closedShift3.paid_order_count, 1);
assert.equal(closedShift3.expected_cash, 5000);
assert.equal(closedShift3.actual_cash, 5000);
assert.equal(closedShift3.difference, 0);
assert.equal((await call(`${api}/shifts/current`, kantin)).data, null);
await mockSet({ set_tx: { provider_ref: qLateRef, status: "settlement" } });
const lateHook = await sendWebhook(notification(qLateRef, {
  transaction_id: qLateTx,
  transaction_status: "settlement",
  gross_amount: "16000.00",
}));
assert.equal(lateHook.status, 200);
const qLateAfter = await inspectPayment(qLate.id);
assert.equal(qLateAfter.payment.status, "paid");
assert.equal(qLateAfter.payment.shift_id, shift3.id);
assert.equal(qLateAfter.payment.next_reconcile_at, null);
assert.deepEqual(qLateAfter.events.at(-1), {
  source: "webhook",
  provider_status: "settlement",
  outcome: "paid",
});
const qLateDetail = await getOrder(qLate.id);
assert.equal(qLateDetail.status, "lunas");
assert.equal(qLateDetail.sub_orders.length, 1);
assert.equal(qLateDetail.sub_orders[0].outlet_id, outletA);
assert.equal(qLateDetail.sub_orders[0].total, 16000);
const shift3After = (await shiftsFor(kantin)).find((row) => row.id === shift3.id);
assert.equal(shift3After.qris_received, 56000);
assert.equal(shift3After.paid_order_count, 2);
assert.equal(shift3After.cash_received, 0);
assert.equal(shift3After.expected_cash, 5000);
assert.equal(shift3After.actual_cash, 5000);
assert.equal(shift3After.difference, 0);
const dashQris2 = (await call(`${api}/dashboard`, kantin)).data;
assert.deepEqual(dashQris2.gross_received, { cash: 112000, qris: 56000 });
assert.equal(dashQris2.outlet_revenue, 152000);
assert.equal(dashQris2.active_shift, null);
const reportQris3 = (await call(`${api}/reports/sales?${reportQuery}`, kantin)).data;
assert.deepEqual(reportQris3.gross_received, { cash: 112000, qris: 56000 });
assert.deepEqual(reportQris3.outlet_sales, [
  { outlet_id: outletA, outlet_name: "Warung A", revenue: 144000, sub_order_count: 5 },
  { outlet_id: outletB, outlet_name: "Warung B", revenue: 8000, sub_order_count: 1 },
]);
const qLateReceipt = (await call(`${api}/orders/${qLate.id}/receipt`, kantin)).data;
assert.equal(qLateReceipt.payment_method, "qris");
assert.equal(qLateReceipt.cashier_name, null);
assert.equal(qLateReceipt.total, 16000);

// Terminal provider states and cancellation flows under a fresh shift.
await mockSet({ reset: true });
const shift4 = (await post(`${api}/shifts/open`, kantin, { opening_cash: 10000 })).data;
async function createPendingQris() {
  const res = await post(`${api}/orders/walk-in`, kantin, {
    client_order_id: randomUUID(),
    payment_method: "qris",
    items: [{ menu_item_id: itemA.id, qty: 1 }],
  }, 201);
  const order = res.data.order;
  assert.equal(order.payment.status, "pending");
  const db = await inspectPayment(order.id);
  assert.equal(db.payment.status, "pending");
  assert.match(db.payment.qr_image_url, /^https:\/\//);
  assert.ok(db.payment.expires_at);
  return {
    order,
    token: res.data.order_token,
    db,
    ref: db.payment.provider_ref,
    tx: db.payment.transaction_id,
  };
}

const qExpire = await createPendingQris();
await mockSet({ set_tx: { provider_ref: qExpire.ref, status: "expire" } });
assert.equal((await sendWebhook(notification(qExpire.ref, {
  transaction_id: qExpire.tx,
  transaction_status: "expire",
  status_code: "407",
  gross_amount: "16000.00",
}))).status, 200);
const qExpireDb = await inspectPayment(qExpire.order.id);
assert.equal(qExpireDb.payment.status, "expired");
assert.equal(qExpireDb.payment.paid_at, null);
assert.equal(qExpireDb.payment.next_reconcile_at, null);
assert.deepEqual(qExpireDb.events.at(-1), {
  source: "webhook",
  provider_status: "expire",
  outcome: "expired",
});
const qExpireDetail = await getOrder(qExpire.order.id);
assert.equal(qExpireDetail.status, "kedaluwarsa");
assert.equal(qExpireDetail.cancelled_at, null);
assert.equal(qExpireDetail.sub_orders.length, 0);
assert.equal(
  (await post(`${api}/orders/${qExpire.order.id}/void`, kantin, { reason: "Coba batal" }, 409))
    .error.code,
  "INVALID_STATUS_TRANSITION",
);

const qCancel = await createPendingQris();
await mockSet({ set_tx: { provider_ref: qCancel.ref, status: "cancel" } });
assert.equal((await sendWebhook(notification(qCancel.ref, {
  transaction_id: qCancel.tx,
  transaction_status: "cancel",
  status_code: "407",
  gross_amount: "16000.00",
}))).status, 200);
const qCancelDb = await inspectPayment(qCancel.order.id);
assert.equal(qCancelDb.payment.status, "cancelled");
assert.equal(qCancelDb.payment.cancel_reason, null);
assert.deepEqual(qCancelDb.events.at(-1), {
  source: "webhook",
  provider_status: "cancel",
  outcome: "cancelled",
});
const qCancelDetail = await getOrder(qCancel.order.id);
assert.equal(qCancelDetail.status, "dibatalkan");
assert.equal(qCancelDetail.cancellation_reason, "Pembayaran QRIS dibatalkan oleh gateway.");
assert.ok(qCancelDetail.cancelled_at);

const qDeny = await createPendingQris();
await mockSet({ set_tx: { provider_ref: qDeny.ref, status: "deny" } });
assert.equal((await sendWebhook(notification(qDeny.ref, {
  transaction_id: qDeny.tx,
  transaction_status: "deny",
  status_code: "202",
  gross_amount: "16000.00",
}))).status, 200);
const qDenyDb = await inspectPayment(qDeny.order.id);
assert.equal(qDenyDb.payment.status, "cancelled");
assert.deepEqual(qDenyDb.events.at(-1), {
  source: "webhook",
  provider_status: "deny",
  outcome: "cancelled",
});
assert.equal((await getOrder(qDeny.order.id)).status, "dibatalkan");

const qFailure = await createPendingQris();
await mockSet({ set_tx: { provider_ref: qFailure.ref, status: "failure" } });
assert.equal((await sendWebhook(notification(qFailure.ref, {
  transaction_id: qFailure.tx,
  transaction_status: "failure",
  status_code: "202",
  gross_amount: "16000.00",
}))).status, 200);
const qFailureDb = await inspectPayment(qFailure.order.id);
assert.equal(qFailureDb.payment.status, "failed");
assert.deepEqual(qFailureDb.events.at(-1), {
  source: "webhook",
  provider_status: "failure",
  outcome: "failed",
});
const qFailureDetail = await getOrder(qFailure.order.id);
assert.equal(qFailureDetail.status, "dibatalkan");
assert.equal(qFailureDetail.cancellation_reason, "Pembayaran QRIS gagal diproses.");
const reportBeforeVoid = (await call(`${api}/reports/sales?${reportQuery}`, kantin)).data;
assert.deepEqual(reportBeforeVoid.gross_received, { cash: 112000, qris: 56000 });
assert.deepEqual(reportBeforeVoid.outlet_sales, reportQris3.outlet_sales);
assert.equal((await call(`${api}/dashboard`, kantin)).data.unpaid_order_count, 2);

// Missing QR actions are recovered from the documented QR endpoint.
await mockSet({ charge_mode: "ok_no_actions" });
const qVoidRes = await post(`${api}/orders/walk-in`, kantin, {
  client_order_id: randomUUID(),
  payment_method: "qris",
  items: [{ menu_item_id: itemA.id, qty: 1 }],
}, 201);
const qVoidOrder = qVoidRes.data.order;
const qVoidDb0 = await inspectPayment(qVoidOrder.id);
assert.equal(qVoidOrder.payment.status, "pending");
assert.equal(
  qVoidOrder.payment.qr_image_url,
  `https://mock.midtrans.test/v2/qris/${qVoidDb0.payment.transaction_id}/qr-code`,
);
assert.ok(qVoidOrder.payment.expires_at);
const voidOk = await post(`${api}/orders/${qVoidOrder.id}/void`, kantin, {
  reason: "Salah input",
}, 200);
assert.equal(voidOk.data.order.status, "dibatalkan");
assert.equal(voidOk.data.order.payment.status, "cancelled");
const voidOkDetail = await getOrder(qVoidOrder.id);
assert.equal(voidOkDetail.cancellation_reason, "Salah input");
assert.ok(voidOkDetail.cancelled_at);
const voidOkDb = await inspectPayment(qVoidOrder.id);
assert.equal(voidOkDb.payment.status, "cancelled");
assert.equal(voidOkDb.payment.cancel_reason, "Salah input");
assert.ok(voidOkDb.payment.cancel_requested_at);
assert.equal(voidOkDb.payment.cancel_requested_by, k.user_id);
assert.equal(voidOkDb.payment.next_reconcile_at, null);
assert.deepEqual(voidOkDb.events.slice(-2), [
  { source: "cancel", provider_status: "pending", outcome: "requested" },
  { source: "cancel", provider_status: "cancel", outcome: "cancelled" },
]);

// Void stays 202 while gateway cancellation is unconfirmed, then reconciles.
const qWait = await createPendingQris();
await mockSet({ cancel_mode: "pending" });
const voidWait = await post(`${api}/orders/${qWait.order.id}/void`, kantin, {
  reason: "Pelanggan batal",
}, 202);
assert.equal(voidWait.data.order.status, "menunggu_bayar");
assert.equal(voidWait.data.order.payment.status, "pending");
const qWaitDb1 = await inspectPayment(qWait.order.id);
assert.equal(qWaitDb1.payment.status, "pending");
assert.equal(qWaitDb1.payment.cancel_reason, "Pelanggan batal");
assert.ok(qWaitDb1.payment.cancel_requested_at);
assert.deepEqual(qWaitDb1.events.slice(-2), [
  { source: "cancel", provider_status: "pending", outcome: "requested" },
  { source: "cancel", provider_status: "pending", outcome: "pending" },
]);
await makeDue(qWait.order.id, true);
const recWait = await sendReconcile(serviceKey);
assert.equal(recWait.status, 200);
assert.equal(recWait.body.ok, true);
assert.equal(recWait.body.claimed, 1);
assert.equal(recWait.body.processed, 1);
assert.equal(recWait.body.completed, 1);
const qWaitDb2 = await inspectPayment(qWait.order.id);
assert.equal(qWaitDb2.payment.status, "cancelled");
assert.equal(qWaitDb2.payment.next_reconcile_at, null);
assert.deepEqual(qWaitDb2.events.at(-1), {
  source: "cancel",
  provider_status: "cancel",
  outcome: "cancelled",
});
const qWaitDetail = await getOrder(qWait.order.id);
assert.equal(qWaitDetail.status, "dibatalkan");
assert.equal(qWaitDetail.cancellation_reason, "Pelanggan batal");

// A verified settlement wins a cancellation race and stays lunas.
const qRace = await createPendingQris();
await mockSet({ cancel_mode: "settle_race" });
const voidRace = await post(`${api}/orders/${qRace.order.id}/void`, kantin, {
  reason: "Balapan",
}, 200);
const raceOrder = voidRace.data.order;
assert.equal(raceOrder.status, "lunas");
assert.equal(raceOrder.payment.status, "paid");
assert.ok(raceOrder.paid_at);
const qRaceDb = await inspectPayment(qRace.order.id);
assert.equal(qRaceDb.payment.status, "paid");
assert.equal(qRaceDb.payment.cancel_reason, "Balapan");
assert.ok(qRaceDb.payment.cancel_requested_at);
assert.equal(qRaceDb.payment.cancel_requested_by, k.user_id);
assert.equal(qRaceDb.payment.next_reconcile_at, null);
assert.deepEqual(qRaceDb.events.slice(-2), [
  { source: "cancel", provider_status: "pending", outcome: "requested" },
  { source: "cancel", provider_status: "settlement", outcome: "paid" },
]);
const qRaceDetail = await getOrder(qRace.order.id);
assert.equal(qRaceDetail.status, "lunas");
assert.equal(qRaceDetail.sub_orders.length, 1);
assert.equal(qRaceDetail.sub_orders[0].total, 16000);
assert.equal(
  (await post(`${api}/orders/${qRace.order.id}/void`, kantin, { reason: "Lagi" }, 409))
    .error.code,
  "INVALID_STATUS_TRANSITION",
);
let shift4Now = (await call(`${api}/shifts/current`, kantin)).data;
assert.equal(shift4Now.id, shift4.id);
assert.equal(shift4Now.qris_received, 16000);
assert.equal(shift4Now.paid_order_count, 1);
assert.equal(shift4Now.cash_received, 0);
assert.equal(shift4Now.expected_cash, 10000);

// Reconcile endpoint auth and idle response.
assert.equal((await rawCall("/functions/v1/reconcile-qris", { method: "GET" })).status, 405);
assert.equal((await sendReconcile()).status, 401);
assert.equal((await sendReconcile("wrong-key")).status, 401);
const recIdle = await sendReconcile(serviceKey);
assert.equal(recIdle.status, 200);
assert.deepEqual(recIdle.body, { ok: true, claimed: 0, processed: 0, completed: 0 });

// Invalid 2xx charge recovers via Get Status; a missed webhook settles via reconcile.
await mockSet({ charge_mode: "invalid200_created" });
const qMissRes = await post(`${api}/orders/walk-in`, kantin, {
  client_order_id: randomUUID(),
  payment_method: "qris",
  items: [{ menu_item_id: itemA.id, qty: 1 }],
}, 201);
const qMiss = qMissRes.data.order;
assert.equal(qMiss.payment.status, "pending");
const qMissDb0 = await inspectPayment(qMiss.id);
const qMissRef = qMissDb0.payment.provider_ref;
const qMissTx = qMissDb0.payment.transaction_id;
assert.match(qMissTx, /^mock-tx-\d{4}$/);
assert.equal(
  qMiss.payment.qr_image_url,
  `https://mock.midtrans.test/v2/qris/${qMissTx}/qr-code`,
);
assert.ok(qMiss.payment.expires_at);
await mockSet({ set_tx: { provider_ref: qMissRef, status: "settlement" } });
const chargeBeforeReconcile = (await mockGet()).body.counters.charge;
await makeDue(qMiss.id, true);
const recMiss = await sendReconcile(serviceKey);
assert.equal(recMiss.status, 200);
assert.deepEqual(recMiss.body, { ok: true, claimed: 1, processed: 1, completed: 1 });
assert.equal((await mockGet()).body.counters.charge, chargeBeforeReconcile);
const qMissDb = await inspectPayment(qMiss.id);
assert.equal(qMissDb.payment.status, "paid");
assert.equal(qMissDb.payment.shift_id, shift4.id);
assert.equal(qMissDb.payment.next_reconcile_at, null);
assert.deepEqual(qMissDb.events.slice(-2), [
  { source: "charge", provider_status: "pending", outcome: "pending" },
  { source: "reconcile", provider_status: "settlement", outcome: "paid" },
]);
const qMissDetail = await getOrder(qMiss.id);
assert.equal(qMissDetail.status, "lunas");
assert.equal(qMissDetail.sub_orders.length, 1);
shift4Now = (await call(`${api}/shifts/current`, kantin)).data;
assert.equal(shift4Now.qris_received, 32000);
assert.equal(shift4Now.paid_order_count, 2);

// Ambiguous charge returns 202 creating, keeps one provider_ref, and recovers on replay.
const qAmbigBody = {
  client_order_id: randomUUID(),
  payment_method: "qris",
  items: [{ menu_item_id: itemA.id, qty: 1 }],
};
await mockSet({ charge_mode: "error500" });
const qAmbigRes = await post(`${api}/orders/walk-in`, kantin, qAmbigBody, 202);
const qAmbig = qAmbigRes.data.order;
assert.equal(qAmbig.status, "menunggu_bayar");
assert.equal(qAmbig.payment.status, "creating");
assert.equal(qAmbig.payment.qr_image_url, null);
assert.equal(qAmbig.payment.expires_at, null);
const qAmbigDb0 = await inspectPayment(qAmbig.id);
const qAmbigRef = qAmbigDb0.payment.provider_ref;
assert.equal(qAmbigDb0.payment.transaction_id, null);
assert.equal(qAmbigDb0.payment.status, "creating");
assert.equal(qAmbigDb0.payment.shift_id, shift4.id);
assert.deepEqual(qAmbigDb0.events, [
  { source: "charge", provider_status: "unavailable", outcome: "gateway_error" },
]);
const ambigChargeCount = (await mockGet()).body.counters.charge;
assert.equal((await mockGet()).body.transactions.some((tx) => tx.order_id === qAmbigRef), false);
const notFoundHook = await sendWebhook(notification(qAmbigRef, {
  transaction_id: "mock-tx-unknown",
  transaction_status: "settlement",
  gross_amount: "16000.00",
}));
assert.equal(notFoundHook.status, 503);
assert.equal(notFoundHook.body.ok, false);
const qAmbigAfter503 = await inspectPayment(qAmbig.id);
assert.deepEqual(qAmbigAfter503.events, qAmbigDb0.events);
assert.equal(qAmbigAfter503.payment.status, "creating");
const qAmbigNotDue = await post(`${api}/orders/walk-in`, kantin, qAmbigBody, 202);
assert.equal(qAmbigNotDue.data.order.id, qAmbig.id);
assert.equal(qAmbigNotDue.data.order.payment.status, "creating");
assert.equal((await mockGet()).body.counters.charge, ambigChargeCount);
await makeDue(qAmbig.id, true);
const qAmbigRetry = await post(`${api}/orders/walk-in`, kantin, qAmbigBody, 200);
assert.equal(qAmbigRetry.data.order.id, qAmbig.id);
assert.equal(qAmbigRetry.data.order.payment.status, "pending");
assert.match(
  qAmbigRetry.data.order.payment.qr_image_url,
  /^https:\/\/mock\.midtrans\.test\/qr\/mock-tx-\d{4}$/,
);
const mockAfterAmbig = (await mockGet()).body;
assert.equal(mockAfterAmbig.counters.charge, ambigChargeCount + 1);
const ambigCharges = mockAfterAmbig.charge_requests.filter(
  (row) => row.body?.transaction_details?.order_id === qAmbigRef,
);
assert.equal(ambigCharges.length, 2);
assert.equal(ambigCharges.every((row) => row.authorized), true);
const qAmbigDb1 = await inspectPayment(qAmbig.id);
assert.equal(qAmbigDb1.payment.provider_ref, qAmbigRef);
assert.equal(qAmbigDb1.payment.status, "pending");
assert.match(qAmbigDb1.payment.transaction_id, /^mock-tx-\d{4}$/);
assert.deepEqual(qAmbigDb1.events.at(-1), {
  source: "charge",
  provider_status: "pending",
  outcome: "pending",
});
assert.equal(
  (await post(`${api}/orders/${qAmbig.id}/void`, kantin, { reason: "Batal setelah pulih" }, 200))
    .data.order.status,
  "dibatalkan",
);

// Voiding a creating bill with no provider transaction resolves through reconcile.
await mockSet({ charge_mode: "error500" });
const qUncreatedRes = await post(`${api}/orders/walk-in`, kantin, {
  client_order_id: randomUUID(),
  payment_method: "qris",
  items: [{ menu_item_id: itemA.id, qty: 1 }],
}, 202);
const qUncreated = qUncreatedRes.data.order;
assert.equal(qUncreated.payment.status, "creating");
const voidUncreated = await post(`${api}/orders/${qUncreated.id}/void`, kantin, {
  reason: "Batal sebelum dibuat",
}, 202);
assert.equal(voidUncreated.data.order.status, "menunggu_bayar");
assert.equal(voidUncreated.data.order.payment.status, "creating");
const qUncreatedDb0 = await inspectPayment(qUncreated.id);
assert.equal(qUncreatedDb0.payment.cancel_reason, "Batal sebelum dibuat");
assert.ok(qUncreatedDb0.payment.cancel_requested_at);
assert.equal(qUncreatedDb0.payment.cancel_requested_by, k.user_id);
assert.deepEqual(qUncreatedDb0.events.at(-1), {
  source: "cancel",
  provider_status: "creating",
  outcome: "requested",
});
const cancelCountBefore = (await mockGet()).body.counters.cancel;
await makeDue(qUncreated.id, true);
const recUncreated = await sendReconcile(serviceKey);
assert.equal(recUncreated.status, 200);
assert.deepEqual(recUncreated.body, { ok: true, claimed: 1, processed: 1, completed: 1 });
assert.equal((await mockGet()).body.counters.cancel, cancelCountBefore);
const qUncreatedDb1 = await inspectPayment(qUncreated.id);
assert.equal(qUncreatedDb1.payment.status, "cancelled");
assert.equal(qUncreatedDb1.payment.next_reconcile_at, null);
assert.deepEqual(qUncreatedDb1.events.slice(-2), [
  { source: "cancel", provider_status: "creating", outcome: "requested" },
  { source: "cancel", provider_status: "not_found", outcome: "cancelled" },
]);
const qUncreatedDetail = await getOrder(qUncreated.id);
assert.equal(qUncreatedDetail.status, "dibatalkan");
assert.equal(qUncreatedDetail.cancellation_reason, "Batal sebelum dibuat");

// Cafe is QRIS-only: tunai stays unavailable, QRIS needs a shift and settles.
const cafeCategory = (await post(`${api}/outlets/${cafeOutlet.id}/categories`, cafe, {
  name: "Minuman",
})).data;
const cafeItem = (await post(`${api}/outlets/${cafeOutlet.id}/menu-items`, cafe, {
  category_id: cafeCategory.id,
  name: "Kopi Susu",
  price: 12000,
})).data;
const cafeQrisNoShift = await post(`${api}/orders/walk-in`, cafe, {
  client_order_id: randomUUID(),
  payment_method: "qris",
  items: [{ menu_item_id: cafeItem.id, qty: 1 }],
}, 409);
assert.equal(cafeQrisNoShift.error.code, "SHIFT_REQUIRED");
const cafeShift = (await post(`${api}/shifts/open`, cafe, { opening_cash: 0 })).data;
const cafeCash = await post(`${api}/orders/walk-in`, cafe, {
  client_order_id: randomUUID(),
  payment_method: "tunai",
  items: [{ menu_item_id: cafeItem.id, qty: 1 }],
}, 409);
assert.equal(cafeCash.error.code, "PAYMENT_METHOD_UNAVAILABLE");
const cafeQrisRes = await post(`${api}/orders/walk-in`, cafe, {
  client_order_id: randomUUID(),
  payment_method: "qris",
  items: [{ menu_item_id: cafeItem.id, qty: 1 }],
}, 201);
const cafeQris = cafeQrisRes.data.order;
assert.equal(cafeQris.total, 12000);
assert.equal(cafeQris.payment.method, "qris");
assert.equal(cafeQris.payment.status, "pending");
assert.match(cafeQris.payment.qr_image_url, /^https:\/\/mock\.midtrans\.test\/qr\//);
assert.ok(cafeQris.payment.expires_at);
const cafeDb = await inspectPayment(cafeQris.id);
const cafeRef = cafeDb.payment.provider_ref;
const cafeTx = cafeDb.payment.transaction_id;
assert.equal(cafeDb.payment.shift_id, cafeShift.id);
await mockSet({ set_tx: { provider_ref: cafeRef, status: "settlement" } });
assert.equal((await sendWebhook(notification(cafeRef, {
  transaction_id: cafeTx,
  transaction_status: "settlement",
  gross_amount: "12000.00",
}))).status, 200);
const cafePaid = await getOrder(cafeQris.id, cafe);
assert.equal(cafePaid.status, "lunas");
assert.equal(cafePaid.sub_orders.length, 1);
assert.equal(cafePaid.sub_orders[0].outlet_id, cafeOutlet.id);
assert.equal(cafePaid.sub_orders[0].total, 12000);
const cafeReceipt = (await call(`${api}/orders/${cafeQris.id}/receipt`, cafe)).data;
assert.equal(cafeReceipt.payment_method, "qris");
assert.equal(cafeReceipt.cashier_name, null);
assert.equal(cafeReceipt.total, 12000);
const cafeDash = (await call(`${api}/dashboard`, cafe)).data;
assert.deepEqual(cafeDash.gross_received, { cash: 0, qris: 12000 });
assert.equal(cafeDash.outlet_revenue, 12000);
assert.equal(cafeDash.order_count, 1);
assert.equal(cafeDash.unpaid_order_count, 0);
const cafeQrisReport = (await call(`${api}/reports/sales?${reportQuery}`, cafe)).data;
assert.deepEqual(cafeQrisReport.gross_received, { cash: 0, qris: 12000 });
assert.deepEqual(cafeQrisReport.outlet_sales, [
  {
    outlet_id: cafeOutlet.id,
    outlet_name: cafeOutlet.name,
    revenue: 12000,
    sub_order_count: 1,
  },
]);
const cafeShiftNow = (await call(`${api}/shifts/current`, cafe)).data;
assert.equal(cafeShiftNow.cash_received, 0);
assert.equal(cafeShiftNow.qris_received, 12000);
assert.equal(cafeShiftNow.paid_order_count, 1);
const cafeShiftClosed = (await post(`${api}/shifts/${cafeShift.id}/close`, cafe, {
  actual_cash: 0,
})).data;
assert.equal(cafeShiftClosed.expected_cash, 0);
assert.equal(cafeShiftClosed.actual_cash, 0);
assert.equal(cafeShiftClosed.difference, 0);
assert.equal(cafeShiftClosed.qris_received, 12000);
assert.equal(cafeShiftClosed.paid_order_count, 1);

// Final kantin shift, dashboard, reports, and order list projection.
const shift4BeforeClose = (await call(`${api}/shifts/current`, kantin)).data;
assert.equal(shift4BeforeClose.qris_received, 32000);
assert.equal(shift4BeforeClose.paid_order_count, 2);
assert.equal(shift4BeforeClose.cash_received, 0);
const closedShift4 = (await post(`${api}/shifts/${shift4.id}/close`, kantin, {
  actual_cash: 10000,
})).data;
assert.equal(closedShift4.expected_cash, 10000);
assert.equal(closedShift4.actual_cash, 10000);
assert.equal(closedShift4.difference, 0);
assert.equal(closedShift4.cash_received, 0);
assert.equal(closedShift4.qris_received, 32000);
assert.equal(closedShift4.paid_order_count, 2);
const finalDash = (await call(`${api}/dashboard`, kantin)).data;
assert.deepEqual(finalDash.gross_received, { cash: 112000, qris: 88000 });
assert.equal(finalDash.outlet_revenue, 184000);
assert.equal(finalDash.unpaid_order_count, 2);
assert.equal(finalDash.active_shift, null);
const finalReport = (await call(`${api}/reports/sales?${reportQuery}`, kantin)).data;
assert.deepEqual(finalReport.gross_received, { cash: 112000, qris: 88000 });
assert.deepEqual(finalReport.outlet_sales, [
  { outlet_id: outletA, outlet_name: "Warung A", revenue: 176000, sub_order_count: 7 },
  { outlet_id: outletB, outlet_name: "Warung B", revenue: 8000, sub_order_count: 1 },
]);
const qrisOrderList = await call(`${api}/orders?payment_method=qris&limit=100`, kantin);
assert.ok(qrisOrderList.data.items.length >= 12);
assert.ok(qrisOrderList.data.items.every((row) => row.payment.method === "qris"));
assert.ok(qrisOrderList.data.items.every((row) => sortedKeys(row.payment).length === 2));
assert.ok(qrisOrderList.data.items.some((row) => row.id === qHappy.id && row.payment.status === "paid"));
assert.ok(
  qrisOrderList.data.items.some(
    (row) => row.id === qExpire.order.id && row.status === "kedaluwarsa",
  ),
);
console.log("OK: QRIS Midtrans, webhook, void, rekonsiliasi, shift, laporan, dan struk Tahap 4.");
})();
}
