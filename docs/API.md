# Kontrak API MultiPOS v1

**Status Tahap 4:** `GET /health`, `GET /me`, `POST /business/onboarding`, seluruh endpoint master data (outlet, kategori, menu, meja, staf outlet), publik `POST /menu/resolve`, alur tunai end-to-end (checkout meja/walk-in, "Saya di kasir", order, pembayaran tunai, void, sub-order outlet, struk), QRIS Midtrans Sandbox end-to-end (checkout + charge Core API, webhook terverifikasi, void/cancel, rekonsiliasi berkala), shift, dashboard, dan laporan penjualan sudah diimplementasikan. Realtime masih berupa rancangan untuk tahap berikutnya. QRIS hanya tersedia bila bisnis punya koneksi Midtrans aktif; cafe tanpa koneksi aktif menampilkan `payment_methods` kosong dan checkout `tunai` tetap ditolak `409 PAYMENT_METHOD_UNAVAILABLE`. [Panduan lokal](../README.md) · [PRD](PRD.md) · [Desain backend](BACKEND-DESIGN.md)

## 1. URL, autentikasi, dan format

| Tujuan | URL |
|---|---|
| API bisnis (semua path pada tabel di bawah) | `{{supabase_url}}/functions/v1/pos-api/v1` |
| Supabase Auth | `{{supabase_url}}/auth/v1` |
| Webhook Midtrans (khusus gateway) | `{{supabase_url}}/functions/v1/midtrans-webhook` |
| Rekonsiliasi QRIS (internal) | `{{supabase_url}}/functions/v1/reconcile-qris` |

- Kirim `Content-Type: application/json` untuk request yang berisi JSON. Kirim `apikey: {{publishable_key}}` untuk Auth/API bisnis. User kasir/staf juga mengirim `Authorization: Bearer {{access_token}}`. FE login/logout dan mengelola sesi lewat SDK Supabase Auth.
- Endpoint pelanggan tidak perlu login. `table_token` dikirim di body untuk melihat menu dan checkout. Untuk status dan "Saya di kasir", kirim `X-Order-Token: {{order_token}}`; tidak perlu nomor order di URL. Konfigurasi CORS mengizinkan origin FE dan header yang disebut di sini. Webhook Midtrans memakai verifikasi signature gateway tanpa API key atau JWT Supabase. `reconcile-qris` bukan untuk FE dan hanya menerima `Authorization: Bearer <service_role_key>` dari penjadwal internal.
- Field mengikuti `snake_case`; ID berupa UUID, tanggal bisnis `YYYY-MM-DD` (WIB), timestamp ISO 8601, uang berupa angka integer dalam Rupiah. `order_no` berupa angka; API menyediakan `order_label` untuk label `#0028`. `paid_at`, `expires_at`, dan field opsional yang belum diketahui bernilai `null`.
- Respons bisnis sukses: `{ "data": … }`. Respons daftar: `{ "data": { "items": [], "next_cursor": null } }`. List menerima `limit` (default 25, maksimal 100) dan `cursor` dari halaman sebelumnya. Cursor opaque terikat filter; ganti filter → buang cursor. Filter `from` dan `to` berupa tanggal WIB inklusif.
- Respons error: `{ "error": { "code": "ITEM_UNAVAILABLE", "message": "Salah satu menu sudah tidak tersedia." } }`. FE memakai `code` untuk percabangan; `message` untuk tampilan. Respons Auth, Storage, dan webhook mengikuti format masing-masing.

| HTTP | Kode utama |
|---|---|
| `400` | `VALIDATION_ERROR` (payload, nilai, cursor atau tanggal tidak valid) |
| `401` | `UNAUTHENTICATED` (JWT staf/kasir tidak ada atau tidak valid) |
| `403` | `FORBIDDEN` (role tidak diizinkan atau akun dinonaktifkan) |
| `404` | `NOT_FOUND`, `TABLE_NOT_FOUND`, `ORDER_NOT_FOUND` (termasuk resource di luar cakupan dan token salah; jangan bocorkan keberadaan resource) |
| `405` | `METHOD_NOT_ALLOWED` (metode HTTP salah) |
| `409` | `ALREADY_EXISTS` (data duplikat seperti label meja atau akun staf), `ITEM_UNAVAILABLE`, `PAYMENT_METHOD_UNAVAILABLE`, `IDEMPOTENCY_CONFLICT`, `SHIFT_REQUIRED`, `SHIFT_ALREADY_OPEN`, `INVALID_STATUS_TRANSITION` |
| `413` | `PAYLOAD_TOO_LARGE` (body onboarding melebihi 4.096 byte; endpoint lain 16.384 byte) |
| `429` | `RATE_LIMITED` (ikuti `Retry-After`) |
| `503` | `SERVICE_UNAVAILABLE` saat request belum dapat diproses; ulangi checkout dengan key yang sama |

Webhook Midtrans membalas `200` untuk notifikasi valid maupun notifikasi tidak valid/no-op tanpa mengubah data, dan `503` untuk gangguan sementara agar Midtrans mengirim ulang notifikasi. Rekonsiliasi mengembalikan `401` bila bearer salah, `405` untuk selain `POST`, dan `200` dengan ringkasan `{ ok, claimed, processed, completed }` saat berhasil.

## 2. Pelanggan dan checkout walk-in

| Akses | Method dan path | Input | Hasil |
|---|---|---|---|
| Pelanggan | `POST /menu/resolve` | `{ table_token }` | `business`, `table`, `payment_methods`, `outlets`; hanya menu aktif dan tersedia |
| Pelanggan | `POST /orders/checkout` | `{ table_token, client_order_id, payment_method, items }` | Detail checkout; `201` baru, `200` replay siap, `202` jika tagihan belum dapat ditampilkan |
| Pelanggan | `GET /order-status` | `X-Order-Token` | Proyeksi order pelanggan, status sub-order, dan `realtime_topic`; `200` |
| Pelanggan | `POST /order-status/request-cashier` | `X-Order-Token`, tanpa body | `{ cashier_requested_at }`; `200`, percobaan ulang tidak mengirim event kedua |
| Kasir | `POST /orders/walk-in` | `{ client_order_id, payment_method, items }` | Bentuk respons dan kode status checkout yang sama; `table` bernilai `null` |

`business = { id, name, kind }`, `table = { id, label, zone }`. `outlets` dalam hasil menu adalah array `{ id, name, categories: [{ id, name, items: [{ id, name, description, price, image_url }] }] }`. Daftar `payment_methods` berisi `tunai` dan/atau `qris`: kantin selalu punya `tunai`, cafe hanya `qris`, dan `qris` muncul untuk keduanya hanya bila bisnis punya koneksi Midtrans aktif. Bila koneksi cafe belum aktif, daftar dapat kosong.

Contoh checkout tunai lintas dua outlet:

```json
{
  "table_token": "{{table_token}}",
  "client_order_id": "6a1203d7-6b10-4dd8-9a12-37f272416fe4",
  "payment_method": "tunai",
  "items": [
    { "menu_item_id": "0ba753be-bdda-4b5e-a63d-048a4197c096", "qty": 2 },
    { "menu_item_id": "a8d48049-d300-4a26-9916-1710b0ae9cd8", "qty": 1 }
  ]
}
```

```json
{
  "data": {
    "order_token": "<token-order>",
    "order": {
      "id": "92e2ae31-8c4c-4bed-b810-2bc3ce00f106",
      "order_type": "meja",
      "order_no": 28,
      "order_label": "#0028",
      "order_date": "2026-12-31",
      "status": "menunggu_bayar",
      "table": { "id": "006b3cfc-173a-4a70-ba3b-44282b7fbd09", "label": "Meja 7", "zone": null },
      "total": 38000,
      "created_at": "2026-12-31T04:00:00Z",
      "paid_at": null,
      "cashier_requested_at": null,
      "items": [
        { "outlet_id": "01d8776e-7034-4e76-89fe-01863e09580e", "outlet_name": "Warung A", "name": "Nasi Ayam", "qty": 2, "unit_price": 15000, "subtotal": 30000 },
        { "outlet_id": "ad20b914-7e31-43b3-aab7-7d0da0c75da6", "outlet_name": "Warung B", "name": "Es Teh", "qty": 1, "unit_price": 8000, "subtotal": 8000 }
      ],
      "payment": { "method": "tunai", "status": "pending", "qr_image_url": null, "expires_at": null },
      "sub_orders": []
    }
  }
}
```

**Aturan integrasi FE:**

- Buat `client_order_id` acak sekali per checkout yang disengaja. Simpan untuk retry setelah timeout. Jangan kirim harga atau total dari FE. Gunakan `order_token` untuk membuka kembali status order, dan simpan hanya pada perangkat pelanggan yang melakukan checkout; jangan masukkan ke analytics atau log.
- Untuk QRIS, `payment.method = qris`. Checkout QRIS baru mewajibkan shift kasir aktif (`409 SHIFT_REQUIRED`). Saat tagihan siap, `payment.status = pending`, `qr_image_url` berisi URL HTTPS, dan `expires_at` berisi batas dari gateway (target 10 menit). Saat `202` atau `payment.status = creating`, `qr_image_url` dan `expires_at` bisa `null`; tampilkan penyiapan pembayaran dan ambil `GET /order-status` memakai `order_token`. Retry dengan `client_order_id` yang sama memakai referensi merchant yang sama dan tidak boleh membuat charge baru; FE tidak perlu membuat order kedua. `GET /order-status` mengembalikan `{ order, realtime_topic }` tanpa mengulang `order_token`; status sub-order pelanggan berupa `{ id, outlet_name, status }`.
- Status order: `menunggu_bayar`, `lunas`, `dibatalkan`, `kedaluwarsa`. Status pembayaran publik: `creating`, `pending`, `paid`, `cancelled`, `expired`, `failed`. Tagihan yang sedang diverifikasi atau dibatalkan tetap menunggu sampai gateway memberi hasil final. Jangan mengubah status order dari timer atau dari tampilan aplikasi pembayaran; timer habis hanya menghentikan tampilan QR lokal, status baru berubah setelah verifikasi provider (`expire`, `cancel`, `deny`, `failure`, atau `settlement`).
- Untuk tunai, tampilkan label, tanggal, meja, daftar item dan total; tombol **Saya di kasir** hanya untuk order tunai yang menunggu. Kasir mendapatkan order yang sudah dibuat; pelanggan tidak perlu menunjukkan barcode tambahan.

## 3. Kasir dan staf outlet

**Urutan untuk FE (Tahap 1):**

1. `GET /health` → `200 { "data": { "status": "ok" } }`. Endpoint ini hanya memeriksa fungsi HTTP. Alias tanpa versi: `/functions/v1/pos-api/health`.
2. Daftar dengan Supabase Auth, verifikasi email, lalu login. `user_metadata.name` opsional untuk nama tampilan kasir; jika kosong, gunakan nama bisnis. Izin akses selalu ditentukan backend.
3. Setelah registrasi kasir, panggil `POST /business/onboarding` dengan `{ "name": "Kantin Melati", "kind": "kantin" }`. Nama 1–120 karakter setelah spasi di tepi dihapus, `kind` opsional. Hasil sukses `200`, termasuk jika request yang sama dikirim ulang. Nama atau jenis bisnis yang berbeda pada percobaan berikutnya menghasilkan `409 IDEMPOTENCY_CONFLICT`. Staf atau akun nonaktif mendapat `403`.
4. Saat login biasa, panggil `GET /me`. Akun yang belum menjalani onboarding dan akun nonaktif menerima `403 FORBIDDEN`. Tampilkan alur pendaftaran bisnis hanya untuk calon kasir. Jangan kirim `business_id` atau `role`. `payment_methods` untuk kantin berisi `["tunai", "qris"]` bila koneksi Midtrans aktif, dan untuk cafe berisi `["qris"]`; tanpa koneksi aktif kantin hanya `["tunai"]` dan cafe `[]`.

**Akun dan master data**

| Akses | Method dan path | Input / hasil `data` |
|---|---|---|
| Kasir baru | `POST /business/onboarding` | `{ name, kind?: "kantin" \| "cafe" }` → `{ business, default_outlet_id }`. Default `kantin`; hasil yang sama saat retry dengan input sama. |
| Kasir/staf | `GET /me` | `{ user_id, name, role, business, outlet_id, payment_methods }`. Untuk staf, `outlet_id` dipakai memilih tampilan outlet. |
| Kasir | `GET /outlets`, `POST /outlets`, `PATCH /outlets/{outlet_id}` | Buat/edit `name`, `description`, `address`, `phone`, `is_active`. Row mengandung `id`, field tersebut, dan `is_default`. |
| Kasir | `GET /outlets/{outlet_id}/categories`, `POST /outlets/{outlet_id}/categories`, `PATCH /categories/{category_id}` | `{ name, is_active }`; row mengandung `id`, `outlet_id` dan field tersebut. |
| Kasir/staf | `GET /outlets/{outlet_id}/menu-items` | Daftar termasuk item habis; staf dibatasi ke outlet sendiri. Row: `id`, `outlet_id`, `category_id`, `name`, `description`, `price`, `image_path`, `image_url`, `is_active`, `is_available`. |
| Kasir | `POST /outlets/{outlet_id}/menu-items`, `PATCH /menu-items/{item_id}` | Input field menu yang bisa diubah: `category_id`, `name`, `description`, `price`, `image_path`, `is_active`, `is_available`; respons row yang sama dengan GET. |
| Kasir/staf | `PATCH /menu-items/{item_id}/availability` | `{ is_available }` → `{ id, is_available }`; staf tidak boleh mengubah harga/data menu lainnya. |
| Kasir | `GET /tables`, `POST /tables`, `PATCH /tables/{table_id}` | `{ label, zone, is_active }`; row juga berisi `id`, `table_token`. |
| Kasir | `POST /tables/{table_id}/rotate-token` | Token baru → row meja; QR lama tidak berlaku untuk order baru. |
| Kasir | `GET /staff`, `POST /staff`, `PATCH /staff/{user_id}` | Buat `{ email, name, initial_password, outlet_id }`, edit `{ is_active }`. Respons `{ user_id, email, name, outlet_id, is_active }`; password tidak dikembalikan. |

Gunakan `PATCH` dengan hanya field yang berubah dan minimal satu field. Pada `POST`, `name`/`label` diperlukan untuk data master, menu memerlukan `category_id` dan `price`, dan seluruh field pembuatan staf wajib. Detail deskripsi/gambar/kontak/zona opsional; status aktif dan stok tersedia default `true`. Field yang tidak dikenal atau tidak boleh diubah (mis. `is_default`, `outlet_id` pada menu) ditolak `400 VALIDATION_ERROR`. `is_default` mengikuti outlet yang dibuat onboarding dan tidak dapat diubah lewat API. Kategori menu harus berada di outlet yang sama dengan item. `image_path` harus berformat `{business_id}/{outlet_id}/{filename}.jpg|jpeg|png|webp` milik outlet item tersebut; path lain ditolak `400`, dan `null` menghapus gambar. Kasir upload gambar melalui SDK Supabase Storage ke `menu-images/{business_id}/{outlet_id}/{filename}` (maksimal 2 MB, JPG/PNG/WebP); simpan object path sebagai `image_path`, bukan URL sembarang. FE merender QR meja dari `table_token` memakai URL halaman pelanggan yang disepakati antar-tim.

- Label meja unik per bisnis; label duplikat menghasilkan `409 ALREADY_EXISTS`. Mematikan meja atau merotasi token membuat token lama ditolak `404 TABLE_NOT_FOUND` oleh `POST /menu/resolve`.
- Akun staf hanya untuk bisnis `kantin`: cafe mendapat `403 FORBIDDEN`. Email, outlet, atau akun staf yang sudah terpakai menghasilkan `409 ALREADY_EXISTS`. Satu outlet maksimal satu akun staf. Email disimpan dalam huruf kecil; `initial_password` 8–72 byte dan tidak pernah dikembalikan. Menonaktifkan staf (`is_active: false`) melarang login Auth sekaligus memutus akses JWT lama; mengaktifkan kembali memulihkan login. Bila pembuatan akun Auth gagal ditautkan, akun yatim dibersihkan atau dilanjutkan aman saat request diulang.
- `POST /menu/resolve` tidak memerlukan JWT dan hanya mengembalikan bisnis/meja aktif, outlet aktif, kategori aktif, serta item aktif dan tersedia. `qris` hanya disertakan bila koneksi Midtrans bisnis aktif; bila belum, `payment_methods` bisa kosong untuk cafe sedangkan kantin selalu memuat `tunai`.

**Transaksi, outlet, dashboard**

| Akses | Method dan path | Input / hasil `data` |
|---|---|---|
| Kasir | `GET /orders` | Filter `status`, `payment_method`, `outlet_id`, `from`, `to`, `order_no` (exact, menerima `28` atau `#0028`). Row adalah ringkasan order tanpa `items`, `sub_orders`, token atau QR image. Tanggal filter berdasarkan tanggal order; antrian tunai mengurutkan yang menekan "Saya di kasir" terlebih dahulu. |
| Kasir | `GET /orders/{order_id}` | Detail `{ order }` seperti contoh checkout, tanpa `order_token`, dengan status lengkap sub-order dan alasan pembatalan/penolakan bila ada. |
| Kasir | `POST /orders/{order_id}/confirm-cash-payment` | Tanpa body → `{ order }` setelah lunas. Metode harus `tunai` dan shift aktif. |
| Kasir | `POST /orders/{order_id}/void` | `{ reason }` → `{ order }`. Tunai langsung `200` `dibatalkan`. QRIS hanya untuk order `menunggu_bayar`: `200` bila gateway sudah mengonfirmasi cancel, atau bila pembayaran settlement menang balapan (`lunas`); `202` selama permintaan cancel belum final. |
| Kasir | `GET /orders/{order_id}/receipt` | Data order lunas: `business_name`, nomor/tanggal, meja/sumber, `items`, `total`, `payment_method`, `paid_at`, `cashier_name` (`null` untuk QRIS otomatis). FE mencetak struk. |
| Kasir/staf | `GET /outlets/{outlet_id}/sub-orders` | Filter `status`, `from`, `to` berdasarkan tanggal pembayaran. Satu endpoint untuk antrian (`masuk`, `diproses`, `siap`) dan riwayat (`selesai`, `ditolak`); `status` boleh berisi beberapa nilai dipisah koma. |
| Kasir/staf | `GET /sub-orders/{sub_order_id}` | Detail sub-order. Staf tidak menerima rincian item/pembayaran order induk. |
| Kasir/staf | `PATCH /sub-orders/{sub_order_id}/status` | `{ status, reason? }`; alasan wajib saat `ditolak`. Respons detail sub-order. |
| Kasir | `GET /shifts`, `GET /shifts/current` | Daftar shift atau shift berjalan (`data: null` bila belum ada). |
| Kasir | `POST /shifts/open`, `POST /shifts/{shift_id}/close` | `{ opening_cash }` / `{ actual_cash }` → detail shift. |
| Kasir | `GET /dashboard` | Ringkasan hari ini WIB; struktur objek di bawah. |
| Kasir | `GET /reports/sales` | `from`, `to` wajib berdasarkan tanggal pembayaran; `outlet_id` opsional. Respons agregat penerimaan bruto dan `outlet_sales`. |

- **Sub-order:** `{ id, outlet_id, outlet_name, order_no, order_label, order_date, order_type, table_label, status, total, paid_at, updated_at, rejection_reason, items }`. `items` berisi `{ name, qty, unit_price, subtotal }`. Nilai `table_label` kosong untuk walk-in.
- **Shift:** `{ id, opened_at, closed_at, opening_cash, expected_cash, actual_cash, difference, cash_received, qris_received, paid_order_count }`, dengan `difference = actual_cash - expected_cash` saat ditutup. QRIS dihitung pada `qris_received` dan `paid_order_count`; settlement QRIS yang terlambat tetap masuk ke shift asal walaupun shift sudah ditutup, tanpa mengubah `actual_cash` atau selisih kas fisik.
- **Dashboard:** `{ date, gross_received: { cash, qris }, outlet_revenue, order_count, unpaid_order_count, active_sub_orders_by_outlet: [{ outlet_id, outlet_name, count }], unavailable_items: [{ id, name, outlet_id }], active_shift }`. Angka penerimaan/omzet berdasarkan hari pembayaran; jumlah order harian berdasarkan tanggal order; `unpaid_order_count` dan sub-order aktif dapat mencakup carry-over. `active_shift` berisi bentuk shift atau `null`.
- **Laporan:** `{ from, to, gross_received: { cash, qris }, outlet_sales: [{ outlet_id, outlet_name, revenue, sub_order_count }] }`. Filter outlet menyaring bagian `outlet_sales`; `gross_received` tetap total bisnis dalam periode karena satu pembayaran bisa memuat beberapa outlet. Gunakan `/orders` untuk riwayat transaksi.
- Kasir dan staf membaca ulang data yang berubah setelah menerima event Realtime. Cakupan topik dan nama event ada di [spesifikasi Realtime](BACKEND-DESIGN.md#5-realtime). Otorisasi tetap diperlukan walaupun FE sudah mengarahkan akun ke layar yang sesuai.

**Webhook dan rekonsiliasi QRIS**

- `POST {{supabase_url}}/functions/v1/midtrans-webhook` menerima notifikasi JSON Midtrans tanpa `apikey`/JWT Supabase. Handler memverifikasi SHA512 dari `order_id + status_code + gross_amount + server key`, mencocokkan referensi merchant, `merchant_id`, metode `qris`, mata uang `IDR`, `transaction_id` bila ada, dan nominal tepat. Status final diambil dari Get Status Midtrans (server-ke-server), lalu diterapkan idempoten: `settlement` → order `lunas` + sub-order per outlet; `expire` → `kedaluwarsa`; `cancel`/`deny` → `dibatalkan`; `failure` → `failed` + `dibatalkan`. Notifikasi tidak valid, duplikat, atau usang dibalas `200` tanpa mengubah data atau menimpa status final; gangguan sementara Get Status/RPC dibalas `503` agar Midtrans mengirim ulang. Konflik status dicatat di `private.payment_events` untuk rekonsiliasi manual.
- `POST {{supabase_url}}/functions/v1/reconcile-qris` memakai bearer service role dan dipanggil otomatis tiap menit oleh pg_cron/pg_net di Supabase. Endpoint mengambil pembayaran QRIS `creating`/`pending` yang jatuh tempo (`next_reconcile_at`), mengecek Get Status, memulihkan tagihan yang belum sempat dibuat atau QR/expiry yang belum lengkap, dan meneruskan permintaan cancel yang masih tertunda. Handler tidak membuat charge kedua untuk referensi merchant yang sama.
- Untuk Sandbox staging: deploy fungsi, simpan `MIDTRANS_SERVER_KEY`, aktifkan satu koneksi Midtrans di `private.payment_connections`, daftarkan URL webhook di dashboard Midtrans, dan isi Vault `multipos_functions_url` serta `multipos_service_role_key`. Jangan pernah mencetak atau meng-commit nilai secret.

## 4. Verifikasi dengan Postman sebelum FE siap

Gunakan environment lokal (umumnya `http://127.0.0.1:54321` setelah `supabase start`) untuk Auth, data master dan tunai. Gunakan proyek staging untuk webhook Midtrans Sandbox yang perlu URL HTTPS publik; aktifkan koneksi Midtrans dan daftarkan `https://<project-ref>.supabase.co/functions/v1/midtrans-webhook` sebagai Notification URL. Simpan `supabase_url`, `publishable_key`, token sesi per akun, `table_token`, `order_token`, ID fixture, dan `client_order_id` sebagai variabel environment lokal. Koleksi yang diekspor hanya berisi placeholder, tanpa password, server key, atau service-role key.

**Login dan membuka shift**

```http
POST {{supabase_url}}/auth/v1/token?grant_type=password
apikey: {{publishable_key}}
Content-Type: application/json

{"email":"{{cashier_email}}","password":"{{cashier_password}}"}
```

Ambil `access_token` dari respons ke variabel `cashier_token`; ulangi untuk staf outlet A/B dengan variabel token masing-masing.

```http
POST {{supabase_url}}/functions/v1/pos-api/v1/shifts/open
apikey: {{publishable_key}}
Authorization: Bearer {{cashier_token}}
Content-Type: application/json

{"opening_cash":50000}
```

| Skenario | Request/uji | Hasil yang diperiksa |
|---|---|---|
| Tunai kantin | Resolve menu → checkout dari outlet A/B → "Saya di kasir" dua kali → `GET /orders?status=menunggu_bayar&payment_method=tunai&order_no=28` (pakai nomor respons) → konfirmasi dua kali | Satu antrean, satu waktu permintaan, satu pembayaran, dua sub-order terpisah. Item dan total struk sesuai snapshot. |
| Batas akses | Token staf A membaca sub-order B, mengubah harga/menu outlet B atau mengonfirmasi tunai; kasir bisnis lain membuka order kantin; nomor pendek saja dipakai untuk tracking | Ditolak dengan `403`/`404` sesuai cakupan; tidak ada data muncul. Uji juga akses langsung REST yang tidak diizinkan dan akun staf nonaktif dengan JWT lama. |
| Riwayat dan stok | Staf A proses sub-order sampai selesai, buka riwayat, lalu ubah menu menjadi habis | Riwayat hanya outlet A, urutan status tervalidasi, menu habis tidak bisa dipesan. |
| Checkout idempoten | Ulangi payload dan key; lalu ganti kuantitas dengan key sama; kirim dua checkout baru bersamaan | Retry sama mengembalikan order lama, payload berbeda `409`, nomor order baru unik. |
| Cafe | Checkout tunai lalu QRIS dengan merchant Sandbox terkonfigurasi | Tunai `409`; QRIS sukses menghasilkan satu sub-order untuk outlet default dan memberi info ke kasir. |
| QRIS sukses | Buat checkout QRIS di staging, bayar dengan simulator Midtrans Sandbox, lalu `GET /order-status` | Webhook valid memicu `lunas`; kasir melihat pembayaran masuk, tiap outlet menerima bagian sendiri. Callback duplikat hanya menghasilkan satu pelunasan. |
| QRIS gagal/kedaluwarsa | Uji webhook tidak valid, status tertunda, status akhir `expire`, void bersamaan dengan settlement | Webhook tidak sah tidak mengubah order. Timer habis belum membuat status final; status terverifikasi menang; tidak ada penagihan atau distribusi ganda. |
| Shift dan dashboard | Konfirmasi tunai saat shift terbuka; tutup shift sebelum webhook QRIS; baca kembali shift, laporan, dan dashboard | QRIS tetap lunas di shift asal; hitungan kas tutup tidak berubah; bruto dan omzet cocok dengan definisinya. |
| Realtime | Dua client Supabase atau dua tab uji: subscribe kasir dan outlet, lalu panggil konfirmasi tunai di Postman. Coba subscription lintas outlet, topik pelanggan yang tidak valid, dan reconnect. | Sinyal hanya untuk pihak yang berhak; data lengkap dimuat lewat API. Setelah reconnect, hasil baca terbaru mengejar event yang terlewat. |

Postman dipakai untuk HTTP/Auth dan memeriksa perubahan data. Untuk membuktikan otorisasi WebSocket dan reconnect, uji tambahan memakai `supabase-js` dengan token akun sebenarnya; simulasi QRIS sukses wajib memakai Midtrans Sandbox, bukan menandai order lunas dari request klien.
