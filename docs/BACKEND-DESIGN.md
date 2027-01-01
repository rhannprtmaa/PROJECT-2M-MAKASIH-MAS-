# Desain Backend MultiPOS — MVP

**Status:** Tahap 1–4 sudah diimplementasikan: fondasi dan isolasi, master data + resolve menu, alur tunai + shift + laporan, serta QRIS Midtrans Sandbox (charge, webhook, void/cancel, rekonsiliasi). Tahap 4 teruji dengan mock gateway di `npm run test:lite`; deploy dan uji Sandbox nyata di staging adalah langkah berikutnya. Realtime dan Postman collection masih berupa rancangan. [PRD](PRD.md) · [Kontrak API dan uji Postman](API.md)

## 1. Arsitektur

- **Supabase Postgres** adalah sumber data utama. Migrasi SQL mendefinisikan skema, aturan akses (RLS), fungsi transaksional (RPC), dan event Realtime.
- **Supabase Auth** untuk akun kasir dan staf outlet. Pelanggan scan QR meja dari browser dan tidak perlu membuat akun.
- **Supabase Edge Functions** menyediakan API bisnis dan menangani Midtrans. REST bisnis memakai satu entry point `pos-api`; `midtrans-webhook` adalah endpoint publik untuk notifikasi Midtrans; `reconcile-qris` adalah endpoint internal berjadwal yang hanya menerima bearer service role. RPC internal tidak dipanggil langsung oleh FE.
- **Supabase Realtime** mengirim sinyal perubahan ke layar kasir, outlet, dan status pelanggan. Setelah sinyal atau reconnect, FE mengambil ulang data dari API.
- **Supabase Storage** untuk gambar menu. **React/Vite di Cloudflare Pages** dikerjakan tim FE. **Midtrans Sandbox** dipakai untuk pengembangan/test QRIS.

```mermaid
flowchart LR
    FE["Browser pelanggan, kasir, outlet"] --> API["Edge Function pos-api"]
    FE --> AUTH["Supabase Auth"]
    FE --> IMG["Supabase Storage"]
    API --> DB["Postgres, RLS, RPC"]
    API --> MID["Midtrans Core API"]
    MID --> WH["Edge Function midtrans-webhook"]
    WH --> MID
    WH --> DB
    TASK["pg_cron → reconcile-qris"] --> MID
    TASK --> DB
    DB --> RT["Private Broadcast"]
    RT --> FE
```

## 2. Model data dan ERD

`business_id` menjadi batas isolasi antar-usaha. Meja berlaku untuk semua outlet **dalam satu bisnis**. Saat registrasi, satu bisnis dan satu outlet default dibuat bersamaan. Di cafe, outlet default adalah satu-satunya outlet dan kasir mengelola antriannya. Di kantin, kasir menambahkan warung secara manual; outlet default bisa tidak menjual apa pun sampai punya menu aktif.

```mermaid
erDiagram
    AUTH_USERS ||--o| STAFF_ACCOUNTS : "punya peran"
    BUSINESSES ||--|{ OUTLETS : memiliki
    BUSINESSES ||--|{ STAFF_ACCOUNTS : mengatur_akses
    OUTLETS o|--o| STAFF_ACCOUNTS : "menugaskan staf outlet"
    BUSINESSES ||--o{ DINING_TABLES : memiliki
    BUSINESSES ||--o{ SHIFTS : membuka
    BUSINESSES ||--o{ ORDER_COUNTERS : menomori
    BUSINESSES ||--o{ ORDERS : menerima
    DINING_TABLES o|--o{ ORDERS : "sumber order QR"
    OUTLETS ||--o{ MENU_CATEGORIES : mengelompokkan
    MENU_CATEGORIES ||--o{ MENU_ITEMS : memuat
    ORDERS ||--|{ ORDER_ITEMS : berisi
    ORDERS ||--o| PAYMENTS : dibayar
    SHIFTS ||--o{ PAYMENTS : mencatat
    ORDERS ||--o{ SUB_ORDERS : dibagi
    OUTLETS ||--o{ SUB_ORDERS : memproses
    SUB_ORDERS o|--|{ ORDER_ITEMS : mengelompokkan
    ORDERS ||--|| ORDER_ACCESS : dilacak
    PAYMENTS ||--o{ PAYMENT_EVENTS : diaudit
```

| Tabel | Data utama dan aturan |
|---|---|
| `businesses` | `id`, `name`, `kind` (`kantin`/`cafe`, default `kantin`), waktu pembuatan. Mode dipilih saat onboarding dan tetap pada MVP. Kantin mendukung tunai dan QRIS; cafe hanya QRIS. |
| `staff_accounts` | `user_id` → Auth, `business_id`, `role` (`kasir`/`staf_outlet`), `outlet_id`, `name`, `is_active`. Maksimal satu kasir per bisnis dan satu akun staf per outlet; kasir tidak ditautkan ke outlet. |
| `outlets` | `id`, `business_id`, nama dan detail kontak, `is_default`, `is_active`. Tepat satu default per bisnis dibuat saat onboarding; data yang sudah dipakai transaksi dipertahankan. |
| `menu_categories`, `menu_items` | `business_id`, `outlet_id`, kategori, nama, deskripsi, `price`, `image_path`, `is_active`, `is_available`. Kategori dan item harus dalam outlet yang sama. `is_active` untuk pengarsipan menu, `is_available` untuk toggle stok. |
| `dining_tables` | `business_id`, label unik dalam bisnis, zona opsional, status aktif, token QR yang dapat diputar. Token disimpan terbatas untuk pencetakan ulang; rotasi tidak mencabut akses status order yang sudah dibuat. |
| `shifts` | `business_id`, kasir, `opened_at`, `closed_at`, `opening_cash`, `actual_cash`, `expected_cash`, selisih. Indeks unik parsial untuk satu shift terbuka per bisnis. |
| `order_counters` | PK `(business_id, order_date)`; counter dinaikkan atomik dalam transaksi checkout. `order_date` dihitung dari zona `Asia/Jakarta`. |
| `orders` | `id`, `business_id`, tanggal/nomor, `client_order_id`, sumber `meja`/`walk_in`, referensi meja dan snapshot label, metode, status, total, `cashier_requested_at`, timestamp pembayaran, pembatalan beserta alasan/aktor. |
| `order_items` | Referensi order, menu dan outlet, snapshot nama item dan outlet, harga satuan, `qty`, subtotal, `sub_order_id` kosong sampai pelunasan. |
| `payments` | Satu per order untuk MVP. QRIS dibuat saat inisialisasi tagihan (`creating`) dengan referensi merchant stabil `MP-<uuid>`; tunai dicatat saat konfirmasi kasir. Menyimpan shift, koneksi, metode/nominal/status, `provider_transaction_id`, `qr_image_url`, waktu pembayaran/kedaluwarsa, permintaan pembatalan (`cancel_requested_at`, `cancel_reason`, `cancel_requested_by`), serta `reconcile_attempts` dan `next_reconcile_at`. |
| `sub_orders` | `(order_id, outlet_id)` unik, `business_id`, status, subtotal, snapshot nomor/tanggal order dan label meja, alasan penolakan, waktu perubahan. Staf membaca proyeksi sub-order; tidak perlu akses ke order induk. |
| `private.order_access` | Token pelacakan yang acak, terpisah dari nomor order, serta topik Realtime acak terpisah. Token hanya dikembalikan ke checkout yang sah, termasuk retry idempoten dari pemanggil yang sama. |
| `private.payment_connections`, `private.payment_events` | Pemetaan bisnis ke koneksi merchant/server secret, status aktivasi, dan catatan rekonsiliasi gateway. Tidak dapat diakses dari FE. Log audit tidak menyimpan secret, header otorisasi, atau token pelanggan. |

**Integritas dan indeks:** pakai UUID untuk ID, `timestamptz` untuk waktu, integer rupiah dengan batas yang aman di JavaScript dan sesuai gateway untuk QRIS. Tambahkan FK komposit untuk mencegah relasi lintas `business_id`; penautan item ke sub-order juga harus cocok dengan `order_id` dan `outlet_id`. Unik `(business_id, order_date, order_no)` dan `(business_id, client_order_id)`. Indeks daftar order pada bisnis/status/metode/waktu, antrian pada bisnis/outlet/status/waktu, laporan pada bisnis dan `paid_at`, serta lookup internal pada referensi pembayaran dan `next_reconcile_at`. Gunakan batas payung 1–50 jenis item dan 1–99 unit per item; total checkout harus positif dan untuk QRIS berada dalam batas merchant.

## 3. Otorisasi dan RLS

| Operasi | Pelanggan | Kasir | Staf outlet |
|---|---|---|---|
| Melihat menu publik / checkout | Dengan `table_token` aktif; menu bisnis dari token | Bisa checkout walk-in di bisnisnya | — |
| Melacak order / "Saya di kasir" | Dengan `order_token` sah, order itu saja | Bisa membaca order bisnisnya melalui POS | — |
| Mengelola menu, kategori, outlet, meja, akun staf | — | Bisnis sendiri | Baca menu terkait outlet sendiri |
| Mengubah ketersediaan menu | — | Bisnis sendiri | Outlet sendiri |
| Order induk, pembayaran, shift, laporan, struk | — | Bisnis sendiri | — |
| Antrian, status dan riwayat sub-order | Proyeksi status order sendiri | Semua outlet dalam bisnis | Sub-order dan item outlet sendiri |

- Role dan cakupan diambil dari `staff_accounts` aktif dengan `auth.uid()`. `business_id` dari input FE tidak menjadi bukti akses. Untuk akun yang dinonaktifkan, cabut akses aplikasi saat itu juga melalui status akun; nonaktifkan login/refresh melalui Admin Auth dan jangan mengandalkan JWT lama.
- RLS diaktifkan pada tabel aplikasi yang bisa diakses API. Cabut grant yang tidak diperlukan; tidak ada akses langsung `anon` pada order, pembayaran, token, atau data staf. Baca internal untuk staf/kasir memakai JWT pengguna untuk mempertahankan RLS. Checkout pelanggan dan callback Midtrans memanggil operasi server terpilih setelah validasi. Fungsi privileged memakai nama skema eksplisit, `search_path` aman, dan `EXECUTE` diberikan hanya kepada role yang membutuhkannya. Setiap mutasi memeriksa kembali role dan cakupan sebelum menulis.
- Registrasi kasir lewat Supabase Auth, lalu `POST /business/onboarding` setelah verifikasi email. Buat bisnis, akun kasir, dan outlet default dalam satu transaksi idempoten. Identitas yang sudah terdaftar sebagai staf tidak dapat memakai onboarding untuk mengubah perannya. Pembuatan staf via Admin Auth hanya di server; kaitkan ke outlet bisnis pemanggil. Jika proses Auth dan penautan gagal di tengah jalan, retry melanjutkan penautan atau bersihkan akun yatim milik operasi tersebut; akun tanpa keanggotaan tidak mendapat akses apa pun.
- Bucket `menu-images` untuk gambar publik; tetapkan batas 2 MB (2.000.000 byte) dan tipe JPEG, PNG, WebP. Upload/hapus hanya oleh kasir bisnis yang terkait dengan prefix `{business_id}/{outlet_id}/`. Nama file unik; tautan yang disimpan di menu harus memakai prefix outlet item itu.
- Terapkan batas ukuran payload dan rate limit awal pada checkout serta "Saya di kasir". Token dan key idempotensi menggunakan nilai acak berentropi tinggi. Jangan log isi token, dan kirim respons bertoken dengan `Cache-Control: no-store`.

**RPC transaksional utama** (hasil dipetakan oleh Edge Function ke kontrak API):

| Fungsi SQL | Dipanggil dengan | Hasil |
|---|---|---|
| `onboard_business(name text, kind text)` | JWT akun terverifikasi | Bisnis dan outlet default, dibuat bersama atau dikembalikan dari percobaan sebelumnya. |
| `create_table_order(table_token text, client_order_id uuid, method text, items jsonb)` | Backend setelah validasi request publik | Snapshot order; untuk QRIS mengunci shift aktif dan membuat `payments` `creating` dengan referensi stabil sebelum charge. |
| `create_walk_in_order(client_order_id uuid, method text, items jsonb)` | JWT kasir | Sama dengan checkout meja, dengan bisnis dari akun kasir dan tanpa meja. |
| `request_cashier(order_token text)` | Backend untuk order tunai pelanggan | Waktu permintaan pertama. |
| `confirm_cash_payment(order_id uuid)` | JWT kasir | Pembayaran tunai + sub-order, dalam satu transaksi. |
| `apply_qris_status(payment_id uuid, observation jsonb)` | Service role setelah verifikasi gateway | Menerapkan observasi `pending`/`settlement`/`expire`/`cancel`/`deny`/`failure` secara idempoten, memfinalisasi order + sub-order saat lunas, dan mencatat konflik tanpa menimpa status terminal. |
| `record_qris_failure(payment_id uuid, source text, outcome text, final boolean)` | Service role | Backoff kegagalan sementara atau `failed` + order `dibatalkan` untuk penolakan final saat charge. |
| `get_qris_payment_context(order_id uuid)`, `get_qris_payment_by_ref(provider_ref text)` | Service role | Konteks internal pembayaran QRIS untuk Edge Function, tanpa secret. |
| `claim_qris_creating_payment(order_id uuid, lease_seconds integer)`, `claim_qris_reconcile(limit integer, lease_seconds integer)` | Service role | Klaim ber-lease agar hanya satu proses membuat tagihan/merekonsiliasi baris yang sama. |
| `cancel_uncreated_qris_payment(payment_id uuid)` | Service role | Menutup tagihan `creating` tanpa transaksi provider setelah cancel diminta dan Get Status `not_found`. |
| `void_cash_order(order_id uuid, reason text)`, `request_qris_cancellation(order_id uuid, reason text)` | JWT kasir | Batal tunai atau permintaan batal QRIS yang diproses backend ke gateway. |
| `set_sub_order_status(sub_order_id uuid, status text, reason text)`, `set_menu_availability(item_id uuid, is_available boolean)` | JWT kasir/staf | Status setelah validasi cakupan dan transisi. |
| `open_shift(opening_cash bigint)`, `close_shift(shift_id uuid, actual_cash bigint)` | JWT kasir | Shift serta ringkasan kas. |

## 4. Checkout, pembayaran, dan shift

### Checkout dan distribusi

1. Untuk order meja, server tentukan bisnis dari `table_token`; untuk walk-in, dari identitas kasir. Gabungkan item yang sama, validasi kuantitas, outlet, menu aktif/tersedia, metode dan batas nominal. Harga dihitung dari database. Simpan snapshot harga/nama dan buat nomor harian dalam satu transaksi.
2. Retry dengan `client_order_id` sama mengembalikan order yang sama jika konteks meja/kasir, isi keranjang dan metode juga sama. Key yang sama dengan isi berbeda ditolak (`409`). Lakukan lookup retry sebelum validasi ulang harga/ketersediaan; perubahan menu setelah checkout tidak mengubah transaksi lama.
3. Tunai: `request_cashier` menyetel waktu permintaan sekali pada order tunai yang belum dibayar. Kasir membuka order berdasarkan nomor/tanggal, memeriksa total dan mengonfirmasi penerimaan. `confirm_cash_payment` mengunci order dan shift aktif; pelunasan kedua mengembalikan hasil pertama tanpa menggandakan pencatatan. Operasi tutup shift memakai lock shift yang sama agar pencatatan tunai tidak masuk ke shift yang sudah ditutup.
4. Tunai dan QRIS memakai operasi finalisasi yang sama: ubah status pembayaran dan order, buat satu sub-order per outlet dari snapshot, tautkan item, lalu publikasi sinyal Realtime setelah transaksi tersimpan. `UNIQUE` dan penguncian baris menjaga proses dari webhook ganda atau konkuren.
5. Sub-order: `masuk → diproses → siap → selesai`; `masuk` atau `diproses → ditolak` dengan alasan. Mutasi memvalidasi status sebelumnya saat baris dikunci. Jika stok berubah setelah checkout, pembayaran sah tetap dicatat; outlet dapat menolak sesuai alur dan kasir mendapat info untuk penanganan refund manual.

### Midtrans QRIS

1. Buat tagihan melalui [Core API QRIS](https://docs.midtrans.com/reference/qris) dengan nominal dari snapshot dan `order_id` merchant yang unik dan stabil untuk setiap order. Simpan referensi dan shift aktif **sebelum** memanggil gateway. Panggilan eksternal dilakukan di luar transaksi DB; hanya satu proses boleh membuat tagihan satu order pada satu waktu.
2. Jika request gateway timeout atau hasilnya belum jelas, simpan `creating` dan jadwalkan rekonsiliasi menggunakan [Get Status](https://docs.midtrans.com/reference/get-transaction-status). Gunakan kembali referensi yang sama; cek status sebelum mencoba charge ulang dan jangan membuat referensi baru untuk retry. Jika tagihan ditemukan tapi respons awal berisi aksi QR hilang, pulihkan gambar dari endpoint QR QRIS yang didokumentasikan untuk `transaction_id` tersebut dan uji di Sandbox. FE menerima `202` dan mengecek status order; tidak membuat order kedua.
3. `midtrans-webhook` tersedia sebagai endpoint HTTPS publik tanpa JWT Supabase. Cari pembayaran berdasarkan referensi, pilih konfigurasi merchant yang tersimpan, verifikasi signature berdasarkan [dokumentasi Midtrans](https://docs.midtrans.com/docs/https-notification-webhooks), lalu ambil status via koneksi server-ke-server. Cocokkan referensi, merchant, metode, ID transaksi saat tersedia, dan nominal tepat dalam IDR. Gunakan `settlement` yang terverifikasi untuk QRIS; `pending` atau notifikasi lama tidak boleh menimpa status final. Acknowledge dengan `200` setelah pencatatan/idempotent no-op berhasil; kegagalan sementara gunakan `503` dan tetap jalankan rekonsiliasi.
4. Target masa berlaku 10 menit; Sandbox harus membuktikan dukungan acquirer dan sumber `expires_at` sebelum FE menggantungkan timer pada angka itu. Jika timer habis, status tetap `pending` sampai provider mengonfirmasi `expire`, `cancel`, `deny`, atau `settlement`; jangan menyuruh pelanggan membayar lagi saat status belum pasti. `expire` → `kedaluwarsa`, `cancel`/`deny` → `dibatalkan`. Pembatalan manual hanya final setelah [API cancel](https://docs.midtrans.com/reference/cancel-transaction) atau status provider memastikan hasilnya. Jika pembayaran menang dalam balapan cancel, order tetap `lunas`. Bukti uang diterima yang bertentangan dengan status terminal yang pernah diverifikasi dicatat untuk rekonsiliasi manual, tidak dibuang dan tidak langsung membuat pesanan kedua.
5. QRIS terkait shift saat tagihan dibuat; webhook sah tidak ditolak karena shift sudah tutup atau kasir logout. Kas fisik dan selisih ditetapkan saat tutup shift. Total QRIS dan jumlah transaksi pada ringkasan shift dapat berubah saat settlement terlambat. `paid_at` dipakai untuk laporan harian, terpisah dari shift operasional.
6. Sandbox boleh memakai satu merchant uji yang dikelola server untuk dua bisnis dummy. Untuk produksi, QRIS baru diaktifkan setelah konfigurasi merchant/penerima dana milik bisnis diverifikasi. Tidak ada split dana otomatis per warung. `MIDTRANS_SERVER_KEY` sandbox dan konfigurasi produksi disimpan di server, terpisah antar-environment. Uji pembayaran dari HP yang sama dengan aplikasi QRIS yang ditargetkan; dukungan unggah gambar atau alur aplikasi pembayaran perlu dibuktikan. Uji webhook di Sandbox tidak menggantikan uji perangkat tersebut.

**Implementasi Tahap 4:** `private.require_payment_method`, `private.qris_enabled`, dan `resolve_menu` membaca koneksi `private.payment_connections` aktif ber-provider `midtrans`; `create_order_core` menolak QRIS tanpa shift aktif (`409 SHIFT_REQUIRED`) dan menyisipkan `payments` `creating` + `provider_ref = 'MP-' || uuid` dalam transaksi yang sama sebelum Edge Function memanggil Core API (`/v2/charge`, `qris.acquirer=gopay`, `custom_expiry` 10 menit). Respons pending divalidasi terhadap nominal/metode/merchant/transaksi, lalu status dicek ulang; QR diambil dari `actions` (`generate-qr-code-v2`, lalu `generate-qr-code`) atau endpoint fallback `/v2/qris/{transaction_id}/qr-code`. `creating`/`pending` memakai backoff eksponensial lewat `next_reconcile_at` (creating 5–120 detik, pending 10–300 detik), dengan batas 30 detik saat cancel diminta. `midtrans-webhook` dan `reconcile-qris` berbagi orkestrasi TypeScript di `_shared/qris.ts`; `reconcile-qris` memanggil `claim_qris_reconcile` dan dijadwalkan tiap menit oleh `pg_cron` + `pg_net` dengan URL/service key dari Vault. Semua konflik dan no-op penting tercatat di `private.payment_events`; status terminal terverifikasi tidak pernah ditimpa.

**Angka laporan:** penerimaan bruto dihitung dari `payments` lunas (tunai/QRIS); omzet per outlet dari `sub_orders` pada hari pelunasan, mengecualikan `ditolak`. Penolakan tidak mengubah transaksi bruto, dan refund belum dieksekusi/disinkronkan oleh sistem MVP. Status `ditolak` bisa mengoreksi omzet tanggal asal pada laporan. Dashboard harian menampilkan keduanya dengan label berbeda. Daftar order cash boleh melewati tengah malam sampai dibatalkan; hasil pencarian nomor menampilkan `order_date`, meja, dan total agar kasir memilih order yang benar.

## 5. Realtime

| Topik privat | Akses baca | Event |
|---|---|---|
| `business:<business_id>:cashier` | Kasir aktif bisnis itu | `order_created`, `cashier_requested`, `payment_received`, `order_status_changed`, `sub_order_changed`, `menu_availability_changed`, `shift_changed` |
| `outlet:<outlet_id>` | Staf aktif outlet itu dan kasir bisnisnya | `sub_order_created`, `sub_order_changed`, `menu_availability_changed` |
| `order-watch:<opaque>` | Hanya pemegang topik acak yang dikembalikan API setelah membuktikan `order_token` | `order_changed` |

- Gunakan [otorisasi Broadcast Supabase](https://supabase.com/docs/guides/realtime/authorization) pada `realtime.messages`; matikan channel publik dan jangan berikan izin broadcast kepada client. Untuk pelanggan tanpa akun, topik privat bersifat capability: nilai acak panjang tersimpan di tabel internal dan dicocokkan pada policy baca, bukan `order_id`, nomor pendek, atau token menu. Uji kemampuan join tanpa login di staging. Jika subscription tidak tersedia, FE tetap bisa melakukan polling status berbasis `order_token`.
- Payload hanya sinyal, misalnya `{ "order_id": "<uuid>" }` untuk kasir, `{ "sub_order_id": "<uuid>" }` untuk staf, `{}` untuk pelanggan. Informasi notifikasi diambil ulang via API berotorisasi, bukan disisipkan ke event. Broadcast hanya setelah commit; tidak digunakan untuk menandai order lunas di FE.
- FE cek status saat masuk halaman, setelah channel berhasil subscribe/reconnect, saat tab kembali aktif, dan setelah menerima event. Jika channel pelanggan gagal, polling awal 5 detik saat tab aktif dengan backoff saat error; berhenti pada status batal/kedaluwarsa atau setelah seluruh sub-order terminal. Ukur latensi dari commit DB, terpisah dari keterlambatan Midtrans.

## 6. Status pengerjaan backend

| Urutan | Status | Hasil yang bisa diperiksa |
|---|---|---|
| 1. Supabase lokal dan isolasi bisnis | Selesai | Migrasi inti, Auth/onboarding, RLS; seed dua bisnis (kantin A/B dan cafe default). Bisa login dengan Postman dan membuktikan data antar-bisnis terpisah. |
| 2. Master data dan akses pelanggan | Selesai | Akun outlet, outlet/menu/meja, Storage, token QR. Scan/resolve menu menampilkan item bisnis yang benar. |
| 3. Checkout tunai sebagai alur utuh | Selesai | Nomor harian, shift, checkout/walk-in, "Saya di kasir", konfirmasi, struk, distribusi dan riwayat outlet. Satu order lintas dua outlet bisa diuji tanpa FE. |
| 4. QRIS Midtrans Sandbox | Selesai di kode + mock lokal; uji Sandbox staging berikutnya | Charge, status, webhook, batal/kedaluwarsa, rekonsiliasi, webhook ganda, kegagalan gateway, dan pembayaran setelah shift tutup; cafe QRIS saja. |
| 5. Realtime, laporan dan handoff | Berikutnya | Subscription privat, dashboard, laporan, build types, dokumentasi lokal, Postman collection/environment dan smoke test. Uji reconnect dan otorisasi FE. |

Struktur sumber: `supabase/migrations/` (SQL untuk tabel/RLS/RPC), `supabase/functions/` (TypeScript; `pos-api`, `midtrans-webhook`, `reconcile-qris`, dan `_shared`), `supabase/config.jsonc` (Supabase CLI 3), `supabase/seed.sql`, dan `tests/`. `postman/` untuk collection/environment menyusul. Supabase CLI + Docker untuk pengujian lokal; deploy fungsi dan migrasi Tahap 4 ke proyek staging yang dapat diakses Midtrans untuk uji Sandbox nyata. Seluruh skenario HTTP dapat diuji terlebih dahulu sesuai [panduan API](API.md).
