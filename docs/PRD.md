# PRD — MultiPOS

**Sistem POS Multi-Outlet dengan QR Table Ordering, Kasir Terpusat, dan Distribusi Pesanan Realtime**

| Item | Keterangan |
|---|---|
| Versi | 0.5 |
| Status | Acuan MVP untuk implementasi backend dan integrasi frontend |
| Pemilik | Tim MultiPOS (Backend) |
| Audiens | Pengembang Backend & Frontend |
| Referensi | `Flowchart.docx` / `Flowchart.pdf`, `Rencana Arsitektur & Tech Stack Sistem POS Multi-Outlet (1).pdf` |
| Rancangan | [Desain teknis backend](BACKEND-DESIGN.md) · [Kontrak API dan pengujian Postman](API.md) |

---

## 1. Ringkasan Produk

MultiPOS adalah sistem Point of Sale (POS) berbasis web (PWA) dengan inti **kasir + pelanggan**. Sistem ini satu produk yang dipakai banyak pemilik usaha; masing-masing pemilik memiliki akun kasir dan data yang terisolasi. Fokus produk saat ini adalah **skenario kantin**, dengan **skenario cafe** didukung dalam model data yang sama.

- **Kantin (fokus utama / default):** satu kasir pusat dengan daftar outlet/tenant (warung A, B, C) yang ditambahkan manual oleh kasir. Pelanggan memesan dari beberapa warung dalam satu keranjang, lalu membayar dengan:
  - **QRIS** — pelanggan membayar dari HP via QRIS dinamis (payment gateway); begitu lunas, kasir otomatis menerima info dan sub-order langsung dikirim ke tiap warung.
  - **Tunai** — pelanggan membayar di kasir pusat dengan menunjukkan/menyebut **nomor pesanan** (misal `#0028`); kasir mengonfirmasi lalu sub-order dikirim ke tiap warung.
- **Cafe:** kasir dan pelanggan langsung berinteraksi; setiap bisnis otomatis memiliki satu **outlet default**. Pelanggan scan QR meja → order → **QRIS saja** (otomatis via payment gateway) → kasir otomatis dapat info pembayaran masuk.

**Istilah penting:** dalam dokumen ini, **"outlet/tenant"** berarti unit usaha/warung di bawah satu akun kasir (misal warung A, B, C di kantin) — bukan istilah SaaS tenant. **Satu akun kasir = satu bisnis** dengan data yang terpisah dari akun kasir lain.

Pembagian pengembangan:
- **Backend (fokus dokumen ini):** Supabase — PostgreSQL, RLS, RPC/Edge Functions, Realtime, Auth, Storage, integrasi payment gateway.
- **Frontend:** React + TypeScript + Vite (PWA), Tailwind CSS + shadcn/ui, Zustand + TanStack Query, di-host di Cloudflare Pages.

## 2. Latar Belakang & Masalah

- Pengelola kantin/food court butuh satu kasir pusat untuk banyak warung, sementara pemilik cafe butuh sistem kasir sederhana untuk satu tempat.
- Pelanggan harus bisa memesan tanpa mengunduh aplikasi dan tanpa membuat akun.
- Warung/outlet butuh notifikasi pesanan instan begitu pembayaran lunas agar pesanan tidak terlewat.
- Kasir butuh tahu pembayaran QRIS masuk secara otomatis (tanpa mengecek mutasi manual) dan cara cepat mengenali pesanan tunai pelanggan.
- Pengembangan awal menggunakan Midtrans Sandbox tanpa transaksi uang nyata. Biaya cloud dan tarif QRIS produksi mengikuti paket dan perjanjian merchant yang berlaku.

## 3. Tujuan & Metrik Keberhasilan

| Tujuan | Metrik | Target |
|---|---|---|
| Distribusi pesanan realtime | Waktu dari commit pelunasan sampai sub-order tampil di layar outlet saat terhubung | Target < 1 detik di staging |
| Pembayaran QRIS otomatis | Waktu dari webhook yang dapat diverifikasi diterima sampai kasir dapat info saat terhubung | Target < 5 detik; waktu pengiriman webhook bergantung pada gateway |
| Pemesanan tanpa hambatan | Pelanggan bisa checkout tanpa login/aplikasi | 100% alur QR tanpa akun |
| Akurasi transaksi | Order ganda akibat retry/webhook ganda | 0 (idempoten `client_order_id` & `provider_ref`) |
| Kecepatan kasir | Mencari & mengonfirmasi order tunai | ≤ 3 aksi (cari nomor / klik badge "Di kasir" → cocokkan → Terima Tunai) |
| Biaya awal | Biaya bulanan tetap | Rp0 (free tier Supabase & Cloudflare Pages) + biaya per transaksi gateway |
| Fleksibilitas skenario | Cafe (single outlet) ↔ Kantin (multi-outlet) | Satu model data, tanpa migrasi saat menambah outlet |

## 4. Ruang Lingkup

### 4.1 Dalam Scope (MVP / v1)

1. Multi-bisnis: banyak pemilik cafe/kantin dapat mendaftar sebagai kasir dengan data terisolasi; satu akun kasir = satu bisnis.
2. Autentikasi & akun: registrasi/login kasir, ubah password, kelola akun staf outlet.
3. Manajemen outlet: outlet default otomatis untuk cafe; kasir dapat menambah outlet/tenant (warung) untuk kantin; aktif/nonaktif.
4. Metode pembayaran per bisnis: kantin mendukung `tunai` dan `qris`; cafe hanya `qris`. QRIS tersedia untuk checkout setelah konfigurasi merchant aktif.
5. Manajemen kategori & menu per outlet (harga, gambar, ketersediaan).
6. Manajemen meja global + generate QR token per meja.
7. Pemesanan pelanggan via QR meja: daftar menu, cari/filter, keranjang multi-outlet, checkout, pilih metode pembayaran.
8. **QRIS dinamis otomatis via payment gateway**: tagihan QRIS per order, webhook, order otomatis `lunas`, notifikasi realtime ke kasir, status `kedaluwarsa` bila tidak dibayar.
9. **Tunai di kasir**: nomor pesanan harian `#0028`, pencarian nomor di layar kasir, tombol "Saya di kasir", konfirmasi "Terima Tunai".
10. POS kasir: daftar order realtime, input order manual/walk-in, konfirmasi tunai, batalkan order sebelum lunas.
11. Pemecahan order menjadi sub-order per outlet + distribusi realtime ke layar outlet.
12. Layar outlet: daftar sub-order realtime, update status, toggle stok menu tersedia/habis, **riwayat sub-order outlet**.
13. Shift kasir: buka/tutup shift, ringkasan kas.
14. Laporan: rekap omzet per outlet, riwayat transaksi, rekap metode pembayaran.
15. **Ringkasan dashboard kasir** (omzet hari ini, order aktif, sub-order berjalan per outlet, menu habis).
16. Data struk untuk dicetak frontend.
17. Storage gambar menu.
18. Realtime untuk kasir, outlet, dan pelacakan status pelanggan.

### 4.2 Di Luar Scope (v1) — Fase 2 / Nanti

- Split settlement otomatis ke rekening masing-masing outlet.
- Transaksi offline penuh (antrian lokal). v1 online-first; backend menyiapkan idempotency untuk fase berikut.
- Analitik lanjutan (grafik tren, perbandingan periode, ekspor laporan).
- Aplikasi mobile native (Android/iOS).
- Pajak, service charge, diskon/promo, voucher, loyalty.
- Inventaris bahan baku.
- Notifikasi eksternal (WhatsApp/email/push).
- Multi-bahasa dan multi-mata uang.
- Manajemen kurir/pengiriman.
- Beberapa akun login kasir dalam satu bisnis (v1: satu akun kasir per bisnis).

## 5. Pengguna & Peran

| Peran | Deskripsi | Cara Masuk | Akses Utama |
|---|---|---|---|
| **Pelanggan** (`user`) | Pengunjung yang memindai QR meja; anonim tanpa akun | Token meja (QR) + token order | Lihat menu tersedia, buat order, membayar QRIS / melihat nomor pesanan tunai, pantau status order miliknya |
| **Kasir** (`kasir`) | Pemilik/operator bisnis (kantin atau cafe); mendaftar sendiri; memiliki 1..n outlet (outlet default otomatis; tambahan = warung untuk kantin) | Email + password | Semua fitur bisnisnya: manajemen outlet/menu/meja, POS, penerimaan info pembayaran, ringkasan dashboard, shift, laporan, kelola akun staf |
| **Staf Outlet** (`staf_outlet`) | Akun turunan yang dibuat kasir, terikat pada satu outlet/tenant; hanya dipakai di skenario kantin; punya tampilan layar outlet yang berbeda dari kasir | Email + password | Layar outlet: proses sub-order outletnya, toggle stok menu outletnya, lihat riwayat sub-order outletnya |

**Keputusan peran:**
- v1 **tidak ada role admin terpisah** — kasir adalah peran tertinggi di bisnisnya.
- **Multi-bisnis:** setiap akun kasir = satu bisnis dengan data terisolasi (RLS per pemilik/kasir). Akun kasir A tidak dapat melihat data bisnis B.
- **Skenario cafe:** hanya ada outlet default (boleh disembunyikan di UI) dan tidak ada staf outlet; kasir mengerjakan semuanya.
- **Skenario kantin:** kasir menambah outlet/tenant; satu akun `staf_outlet` dibuat per outlet (terikat satu outlet).
- Aktor "Operasional" pada flowchart 2 dipetakan ke `staf_outlet`.
- `user` bukan akun Supabase Auth; akses anonim dibatasi oleh RLS + token.

## 6. Alur Utama

### 6.1 Pelanggan — Pesan via QR Meja (flowchart 3)

1. Pelanggan scan QR di meja → frontend membuka halaman dengan `table_token`.
2. Sistem memvalidasi token meja → menampilkan daftar menu dari **semua outlet aktif** (hanya item `tersedia`), bisa dicari/difilter. Di skenario cafe hanya ada outlet default.
3. Pelanggan memilih makanan/minuman (boleh dari beberapa outlet) → detail pesanan → keranjang.
4. Checkout: pelanggan memilih metode pembayaran yang tersedia di bisnis tersebut, lalu server memvalidasi & menghitung ulang harga → membuat order `menunggu_bayar` + `order_items` (snapshot) + **nomor pesanan harian** → mengembalikan `order_no`, `order_token`, dan data pembayaran.
5. Pembayaran:
   - **QRIS (kantin & cafe):** sistem membuat tagihan QRIS dinamis via payment gateway (target masa berlaku 10 menit). Pelanggan membayar dari HP → gateway mengirim webhook → order otomatis `lunas` → kasir mendapat info realtime → sub-order dikirim ke outlet. Saat hitung mundur habis, status tetap menunggu konfirmasi gateway sampai status akhir diketahui.
   - **Tunai (kantin):** halaman pelanggan menampilkan **nomor pesanan** besar (misal `#0028`) + total. Pelanggan datang ke kasir pusat, menunjukkan/menyebut nomor; kasir mencari nomor tersebut (atau melihat badge "Di kasir") → mencocokkan item & total → klik "Terima Tunai" → order `lunas` → sub-order dikirim ke outlet.
6. Pelanggan memantau status order & status tiap outlet di halaman order (pakai `order_token`).

### 6.2 Kasir — Operasional Harian (flowchart 1)

Login → buka shift → dashboard POS, lalu:
- **Ringkasan dashboard:** omzet hari ini (tunai vs QRIS), jumlah order, order `menunggu_bayar`, sub-order aktif per outlet, menu habis, status shift.
- **Notifikasi pembayaran QRIS masuk (otomatis):** setiap order QRIS yang lunas via gateway memunculkan notifikasi realtime di layar kasir (nomor pesanan, meja, total, outlet tujuan).
- **Tab Order / UNPAID:** daftar order `menunggu_bayar` (tunai & walk-in) realtime, dilengkapi ringkasan (nomor pesanan, meja, total, waktu). Order dengan permintaan "Saya di kasir" tampil paling atas dengan badge **"Di kasir"**. Ada kolom pencarian nomor pesanan.
- **Terima Tunai:** buka order (dari pencarian/badge/daftar) → cocokkan item & total → klik **"Terima Tunai"** → struk siap dicetak → sub-order dikirim ke outlet.
- **Input Order Manual / Walk-in:** kasir memilih item (bisa lintas outlet) → buat order tanpa meja → bayar tunai (atau tampilkan QRIS) → lunas.
- **Batalkan order** sebelum lunas (void).
- **Tutup shift:** masukkan kas aktual → sistem menampilkan ringkasan kas.
- **Manajemen data:** outlet/tenant, menu, meja + QR, akun staf outlet, dan informasi metode pembayaran.
- **Laporan:** rekap omzet per outlet, riwayat transaksi.

### 6.3 Staf Outlet — Layar Outlet (flowchart 2)

- Login → layar outlet (hanya outletnya sendiri, tampilan berbeda dari kasir).
- Menerima sub-order baru secara realtime (notifikasi + nomor meja / tipe walk-in).
- Daftar proses pemesanan → update status: `masuk → diproses → siap → selesai`, atau `ditolak` bila stok habis.
- Toggle menu **Tersedia / Habis** untuk outletnya → kasir menerima info realtime saat menu habis.
- Riwayat sub-order outletnya (filter tanggal & status).

### 6.4 Kasir — Menyiapkan Sistem Pertama Kali

Daftar akun kasir dan pilih jenis bisnis (default kantin) → atur outlet default (cafe) atau tambah outlet/tenant (kantin) → isi kategori & menu + gambar → daftar meja dan buat QR tiap meja → aktifkan merchant di backend agar QRIS tersedia → buat akun staf outlet bila diperlukan → buka shift.

### 6.5 Perbandingan Dua Skenario

| Aspek | Cafe (single outlet) | Kantin (multi-outlet) |
|---|---|---|
| Posisi | Skenario pendukung | **Fokus utama / default** |
| Akun kasir | 1 pemilik = 1 bisnis | 1 pemilik = 1 bisnis (kantin) |
| Outlet | 1 outlet default otomatis (boleh disembunyikan) | Outlet default + outlet/tenant tambahan (warung A, B, C) |
| Menu | Milik outlet default | Milik masing-masing outlet |
| Staf outlet | Tidak dipakai | 1 akun per outlet (layar outlet, ada riwayat) |
| Metode pembayaran | QRIS saja | QRIS + tunai |
| QRIS | Otomatis via gateway; kasir dapat info saat lunas | Otomatis via gateway; kasir dapat info saat lunas |
| Tunai | — | Bayar di kasir pusat dengan nomor pesanan `#0028`; kasir konfirmasi "Terima Tunai" |
| Distribusi | 1 sub-order internal per order, dikelola dari layar kasir | Sub-order dipecah per outlet + realtime ke layar outlet |
| Laporan | Omzet bisnis | Omzet per outlet |

### 6.6 Detail Alur Tunai & Nomor Pesanan (Kantin)

1. Pelanggan checkout pilih **Tunai** → sistem membuat order `menunggu_bayar` dengan `order_no` urut harian (format `#0028`, reset tiap hari WIB) → tampil besar di halaman pelanggan bersama total & daftar item.
2. *(Opsional)* Saat sudah di depan kasir, pelanggan menekan **"Saya di kasir"** → sistem menandai `cashier_requested_at`, order naik ke urutan teratas di layar kasir dengan badge "Di kasir" + notifikasi realtime.
3. Kasir membuka tab Order/UNPAID → mencari `28`/`#0028` atau melihat order berbadge "Di kasir" → mencocokkan tanggal, item & total dengan yang ditunjukkan pelanggan. Tanggal membantu membedakan order yang masih terbuka dari hari sebelumnya.
4. Kasir klik **"Terima Tunai"** → sistem (atomik) mengubah order menjadi `lunas`, mencatat metode `tunai` + `paid_at` ke shift aktif, membuat sub-order per outlet, dan mengirim event realtime ke layar outlet.
5. `order_no` hanya untuk identifikasi di kasir — bukan autentikasi. Pelacakan pelanggan tetap memakai `order_token` panjang.

## 7. Kebutuhan Fungsional (FR)

### 7.1 Autentikasi & Akun

**AUTH-01 — Registrasi & Login/Logout Kasir**
- Pemilik usaha (kantin/cafe) dapat mendaftar sebagai kasir dengan email + password (Supabase Auth), lalu login/logout.
- Registrasi membuat ruang kerja bisnis baru yang terisolasi + satu outlet default otomatis.
- Kriteria terima: hanya akun kasir yang bisa mengakses fitur manajemen, POS, shift, dan laporan; data antar akun kasir tidak saling terlihat.

**AUTH-02 — Ubah Password**
- Kasir dan staf outlet bisa mengubah password sendiri.
- Kriteria terima: password lama salah → ditolak; perilaku sesi mengikuti ketentuan Supabase Auth.

**AUTH-03 — Kelola Akun Staf Outlet**
- Kasir membuat akun staf outlet: email, nama, password awal, dan outlet penugasan.
- Kasir dapat menonaktifkan/mengaktifkan akun; staf dapat mengganti password.
- Kriteria terima: staf hanya bisa mengakses data outletnya; akun nonaktif tidak bisa login; staf memiliki tampilan layar outlet yang terpisah dari kasir (kontrak API berbeda per peran).

### 7.2 Master Data

**OUTLET-01 — Kelola Outlet / Tenant**
- Setiap akun kasir otomatis memiliki satu outlet default saat registrasi (skenario cafe: outlet default = cafe itu sendiri, boleh disembunyikan di UI).
- Kasir dapat menambah, mengedit, dan menonaktifkan outlet/tenant (nama, deskripsi, alamat, telepon, status aktif) — skenario kantin: warung A, B, C.
- Menambah outlet baru tidak mengubah data lama.
- Kriteria terima: outlet nonaktif tidak menerima order baru dan menunya tidak tampil ke pelanggan; sub-order lama tetap bisa diselesaikan; outlet hanya dapat diakses oleh kasir pemiliknya (dan staf outlet terkait).

**MENU-01 — Kategori & Menu per Outlet**
- Kasir mengelola kategori dan item menu per outlet: nama, deskripsi, harga (integer Rupiah ≥ 0), gambar, kategori, status ketersediaan.
- Harga dapat berbeda per outlet.
- Kriteria terima: satu item milik tepat satu outlet; pelanggan hanya melihat item tersedia dari outlet aktif; harga dihitung server saat checkout.

**MEJA-01 — Manajemen Meja & QR**
- Kasir mengelola meja: label/nomor, zona (opsional), status aktif.
- Sistem membuat `table_token` acak unik (≥ 128-bit) per meja; token bisa diganti sehingga QR lama tidak berlaku untuk pesanan baru.
- Meja bersifat **global** dalam satu bisnis (tidak terikat outlet) dan dipakai di skenario cafe maupun kantin.

**STORAGE-01 — Gambar Menu**
- Kasir mengunggah gambar menu ke Supabase Storage; format **JPG/PNG/WebP**, ukuran maksimal **2 MB** per gambar.
- Kriteria terima: hanya kasir yang dapat upload/hapus; URL gambar dapat diakses pelanggan.

**PAY-00 — Pengaturan Metode Pembayaran per Bisnis**
- Kasir melihat metode yang tersedia. Kantin mendukung tunai dan QRIS; cafe hanya mendukung QRIS.
- QRIS muncul sebagai opsi pembayaran setelah merchant untuk bisnis tersebut diaktifkan di backend.
- Kriteria terima: pelanggan hanya bisa memilih metode yang aktif; checkout dengan metode nonaktif ditolak server.

### 7.3 Pemesanan Pelanggan

**ORDER-01 — Checkout via QR Meja**
- Input: `table_token`, daftar item (`menu_item_id`, `qty`), `client_order_id` (idempotency key), `payment_method` (`tunai` | `qris`).
- Server memvalidasi: meja aktif, outlet aktif, item tersedia, qty valid, metode pembayaran aktif; menghitung harga dari database (bukan dari client).
- Membuat `orders` + `order_items` (snapshot nama & harga) + `order_no` harian, status `menunggu_bayar`.
  - Jika `qris`: membuat tagihan QRIS dinamis via payment gateway dan mengembalikan QR serta batas waktu tagihan yang diketahui. Referensi gateway disimpan di backend.
  - Jika `tunai`: mengembalikan `order_no` yang ditampilkan di halaman pelanggan.
- Mengembalikan `order_no`, `order_token`, status, dan detail pembayaran.
- Kriteria terima: total = Σ (harga snapshot × qty); request ulang dengan `client_order_id` sama mengembalikan order yang sama (tidak dobel); item habis → ditolak dengan pesan jelas; `order_no` unik per bisnis per hari.

**ORDER-02 — Pelacakan Order Pelanggan**
- Dengan `order_token`, pelanggan dapat melihat: status order, nomor pesanan, status pembayaran (termasuk sisa waktu QRIS), dan status tiap sub-order.
- Kriteria terima: tanpa token yang benar, data order tidak dapat diakses; `order_no` saja tidak cukup untuk melihat detail order publik.

**ORDER-03 — Tombol "Saya di Kasir"**
- Pelanggan dengan `order_token` dapat menandai order tunai `menunggu_bayar` bahwa dirinya sudah di kasir.
- Sistem mengisi `cashier_requested_at`, mengurutkan order di atas daftar kasir, memberi badge "Di kasir", dan mengirim event realtime ke kasir.
- Idempoten: menekan berulang tidak menggandakan notifikasi.
- Kriteria terima: hanya berlaku untuk order `menunggu_bayar` dengan metode tunai; flag dapat di-reset saat order selesai/dibatalkan.

### 7.4 Pembayaran

**PAY-01 — QRIS Dinamis Otomatis (Payment Gateway)**
- Backend membuat tagihan QRIS per order (nominal = total order, masa berlaku **10 menit** selama didukung konfigurasi/acquirer Midtrans). UI memakai waktu kedaluwarsa yang dikonfirmasi gateway.
- Provider default: **Midtrans** (mode sandbox saat pengembangan); arsitektur dibuat agar provider dapat diganti (Xendit/Tripay).
- Gateway mengirim webhook ke Edge Function; backend memverifikasi tanda tangan & keaslian payload, lalu memproses idempoten.
- Pembayaran sukses terverifikasi: `payments.status = paid`, `orders.status = lunas`, `paid_at` diisi, pembayaran dicatat ke shift asal tagihan → sub-order dibuat → event realtime ke kasir dan layar outlet. Shift yang sudah ditutup tidak menghalangi pencatatan.
- Status akhir gateway `expire` membuat order `kedaluwarsa`; penolakan/pembatalan terverifikasi membuat order `dibatalkan` dengan alasan. Timeout jaringan atau hitung mundur habis belum membuktikan pembayaran gagal.
- Kriteria terima: webhook ganda/retry tidak memproses dua kali; nominal & `provider_ref` divalidasi; secret key gateway hanya ada di Supabase Edge Functions; status order tidak pernah dilunasi oleh client secara langsung.

**PAY-02 — Pembayaran Tunai di Kasir**
- Order tunai berstatus `menunggu_bayar` sampai kasir menekan "Terima Tunai".
- Kasir dapat mencari order berdasarkan `order_no` (misal `28` atau `#0028`) dan melihat daftar order tunai `menunggu_bayar`.
- Kriteria terima: hanya kasir pemilik bisnis yang dapat mengonfirmasi; konfirmasi mencatat metode `tunai` + shift aktif; order QRIS tidak bisa dikonfirmasi lewat "Terima Tunai".

**PAY-03 — Nomor Pesanan Harian**
- Setiap order mendapat `order_no` integer berurutan per bisnis per tanggal (WIB), ditampilkan sebagai `#0028` (minimal 4 digit, nol di depan).
- Unik per kombinasi `(bisnis, tanggal, order_no)`; counter atomik aman untuk checkout bersamaan.
- Kriteria terima: tidak ada nomor ganda di hari yang sama; reset otomatis tiap ganti hari WIB; pencarian nomor di kasir hanya mencakup bisnisnya sendiri.

### 7.5 POS Kasir

**POS-01 — Daftar Order Masuk & Notifikasi Pembayaran**
- Kasir melihat daftar order `menunggu_bayar` (tunai & walk-in) secara realtime, lengkap dengan nomor pesanan, meja, total, waktu, dan badge "Di kasir".
- Kasir menerima notifikasi realtime setiap order QRIS otomatis `lunas` (nomor pesanan, meja, total, outlet tujuan).
- Terdapat pencarian nomor pesanan.

**POS-02 — Input Order Walk-in**
- Kasir membuat order atas nama pelanggan tanpa meja, item bisa lintas outlet.
- `order_type = walk_in`, status awal `menunggu_bayar`, memakai metode yang tersedia untuk bisnis; mengikuti alur distribusi yang sama setelah lunas.

**POS-03 — Terima Tunai (Konfirmasi Pembayaran Manual)**
- Kasir menandai order tunai `menunggu_bayar` sebagai `lunas` dengan metode aktual `tunai`, tercatat pada shift aktif.
- Atomik: perubahan status + pembuatan sub-order per outlet + event realtime.
- Kriteria terima: tidak bisa lunas tanpa shift aktif; tidak bisa lunas dua kali; order `dibatalkan`/`kedaluwarsa` tidak bisa dilunasi; setelah transaksi berhasil, harga & item terkunci.

**POS-04 — Batalkan Order (Void)**
- Hanya untuk status `menunggu_bayar`, mencatat alasan dan siapa yang membatalkan. Untuk QRIS, pembatalan harus dikonfirmasi gateway sebelum order menjadi `dibatalkan`.
- Order `lunas` tidak dapat dibatalkan di sistem v1 (refund manual di luar sistem).

**RECEIPT-01 — Data Struk**
- Backend menyediakan data struk: identitas order, nomor pesanan, waktu, kasir, meja/tipe order, item, qty, harga, total, metode bayar, status.
- Pencetakan dilakukan frontend (browser).

### 7.6 Distribusi & Layar Outlet

**SPLIT-01 — Pemecahan Sub-Order**
- Saat order `lunas` (baik otomatis via QRIS maupun manual via tunai), item dikelompokkan per outlet → dibuat satu `sub_order` per outlet.
- Status awal `masuk`; setiap sub-order punya item & total sendiri.
- Kriteria terima: jumlah sub-order = jumlah outlet berbeda dalam order; total seluruh sub-order = total order; tidak ada sub-order untuk order yang belum lunas/dibatalkan/kedaluwarsa. Di skenario cafe (satu outlet default), tetap terbentuk satu sub-order internal.

**OUTLET-02 — Layar Outlet Realtime**
- Staf outlet hanya melihat sub-order milik outletnya.
- Sub-order baru muncul tanpa refresh dalam < 1 detik setelah pelunasan, lengkap dengan nomor meja / tipe walk-in dan daftar item.
- Kriteria terima: staf outlet A tidak dapat melihat atau mengubah sub-order outlet B.

**OUTLET-03 — Update Status Sub-Order**
- Transisi yang diizinkan: `masuk → diproses → siap → selesai`; `masuk`/`diproses → ditolak` (wajib alasan).
- Kasir dapat memperbarui sub-order bisnisnya, termasuk outlet default cafe. Staf terbatas pada outletnya.
- Kriteria terima: transisi tidak valid ditolak; penolakan setelah lunas memicu notifikasi ke kasir untuk refund manual. Sub-order ditolak dikecualikan dari omzet outlet; pencatatan pembayaran bruto tetap utuh.

**OUTLET-04 — Riwayat Sub-Order Outlet**
- Staf outlet dapat melihat riwayat sub-order milik outletnya (filter tanggal & status, pagination).
- Kriteria terima: hanya sub-order outletnya yang tampil; staf outlet lain tidak dapat mengakses; data yang sama dipakai untuk tampilan layar outlet.

**REALTIME-01 — Event Realtime**
- Kasir: order baru (`menunggu_bayar`), order QRIS otomatis lunas (info pembayaran masuk), permintaan "Saya di kasir", perubahan status sub-order, info menu habis.
- Staf outlet: sub-order baru untuk outletnya, perubahan status sub-order.
- Pelanggan (halaman status): perubahan status order & sub-order miliknya (via `order_token`).
- Kriteria terima: event hanya diterima pihak yang berhak; target < 1 detik setelah perubahan data.

### 7.7 Stok Menu

**STOK-01 — Toggle Tersedia / Habis**
- Staf outlet dapat menandai menu outletnya tersedia/habis; kasir dapat mengubah untuk semua outlet.
- Item berstatus habis tidak dapat dipesan pelanggan (divalidasi ulang di server saat checkout).
- Saat menu ditandai habis, kasir menerima info realtime.

### 7.8 Shift Kasir

**SHIFT-01 — Buka / Tutup Shift**
- Kasir membuka shift dengan modal awal (integer ≥ 0); hanya satu shift aktif per akun kasir.
- Penerimaan tunai memerlukan shift aktif. Tagihan QRIS dibuat saat shift aktif dan diikat ke shift asal; pembayaran sah tetap diproses walau webhook tiba setelah shift ditutup.
- Tutup shift: kasir memasukkan kas aktual → sistem mencatat kas seharusnya (modal + tunai), selisih, waktu buka/tutup, dan menampilkan total tunai, QRIS, serta jumlah transaksi. Total QRIS dan jumlah transaksi mengikuti pembayaran terverifikasi yang terkait shift; hitungan kas tunai yang sudah ditutup tidak berubah.
- Riwayat shift dapat dilihat kasir.

### 7.9 Laporan & Dashboard

**REPORT-01 — Rekap Omzet per Outlet**
- Omzet outlet = jumlah total sub-order yang terkait order `lunas` dan tidak `ditolak`; dapat difilter rentang tanggal dan outlet.
- Rekap metode pembayaran (tunai vs QRIS) berdasarkan penerimaan bruto. Riwayat transaksi bisa difilter berdasarkan status, outlet, metode, dan tanggal.
- Rekap per shift kasir.

**DASH-01 — Ringkasan Dashboard Kasir**
- Menampilkan ringkasan operasional hari ini (zona Asia/Jakarta): omzet tunai vs QRIS, jumlah order, jumlah order `menunggu_bayar`, jumlah sub-order aktif per outlet (`masuk`/`diproses`/`siap`), daftar menu habis, dan status shift aktif.
- Kriteria terima: hanya kasir pemilik bisnis yang dapat mengakses; data mengikuti bisnisnya sendiri; grafik tren/perbandingan periode tidak termasuk v1.

## 8. Aturan Bisnis

1. Semua nominal dalam **integer Rupiah**; v1 tanpa pajak, service charge, diskon, atau pembulatan khusus.
2. Nama & harga item di-**snapshot** di `order_items` saat order dibuat; perubahan menu tidak mengubah order lama.
3. Satu order dapat berisi item dari beberapa outlet; pembayaran dilakukan sekali (total penuh) di kasir/gateway.
4. Tidak ada pemecahan pembayaran per outlet di v1; pembagian omzet hanya di laporan.
5. Status order: `menunggu_bayar → lunas` (QRIS terverifikasi atau tunai dikonfirmasi kasir), `menunggu_bayar → dibatalkan` (void kasir atau hasil akhir QRIS), `menunggu_bayar → kedaluwarsa` (status `expire` terverifikasi dari gateway).
6. Status sub-order: `masuk → diproses → siap → selesai`; `masuk`/`diproses → ditolak` (dengan alasan).
7. Outlet nonaktif tidak menerima order baru.
8. Metode pembayaran mengikuti jenis bisnis dan kesiapan gateway; QRIS → otomatis via gateway; tunai → dikonfirmasi kasir.
9. Void hanya untuk order `menunggu_bayar`; untuk QRIS, status akhir mengikuti gateway. Jika pelanggan sudah membayar tetapi webhook terlambat, pembayaran yang terverifikasi tetap dicatat.
10. Waktu disimpan dalam UTC; penomoran harian & laporan memakai zona Asia/Jakarta.
11. Satu meja boleh memiliki beberapa order aktif; setiap order punya nomor & token sendiri.
12. Semua perubahan status keuangan bersifat atomik dan idempoten (termasuk webhook gateway dan retry checkout).
13. Setiap akun kasir adalah satu bisnis dengan data terisolasi; setiap bisnis selalu memiliki minimal satu outlet (outlet default).
14. `order_no` (misal `#0028`) hanya untuk identifikasi di kasir, **bukan autentikasi**; akses pelanggan selalu memakai `order_token` acak panjang.
15. Tombol "Saya di kasir" hanya berlaku untuk order tunai `menunggu_bayar`; tidak mengubah status pembayaran.
16. Tunai hanya tersedia di kantin; cafe hanya memakai `qris`.
17. Tagihan QRIS menargetkan masa berlaku **10 menit**. Timer hanya mengatur tampilan; status `kedaluwarsa` ditetapkan setelah dikonfirmasi gateway.
18. Gambar menu: JPG/PNG/WebP, maksimal 2 MB.

## 9. Kebutuhan Non-Fungsional (NFR)

| Kategori | Ketentuan |
|---|---|
| Performa realtime | Target < 1 detik dari commit untuk event outlet; target < 5 detik dari webhook yang dapat diverifikasi hingga notifikasi kasir. Ukur di staging, rencana region Singapura. |
| Performa halaman | Daftar menu pelanggan termuat < 2 detik pada jaringan 4G (target) |
| Keamanan | RLS aktif di semua tabel; isolasi data antar akun kasir dan antar outlet; anon key hanya untuk akses publik terbatas; perhitungan harga & stok di server; secret key gateway & service role hanya di Edge Functions; verifikasi signature webhook; token QR/order acak kuat; rate limit checkout; upload gambar hanya kasir |
| Keandalan | Operasi kritis atomik (RPC/transaksi DB); idempoten terhadap retry checkout & webhook ganda; frontend reconnect & resync otomatis; penanganan kegagalan gateway (status pending/expired) |
| Skalabilitas & free tier | Realtime hanya di layar kasir, layar outlet, dan halaman status order. Pantau kuota dan kebijakan paket sebelum uji lapangan. |
| Biaya | Rp0/bulan tetap selama dalam free tier Supabase & Cloudflare Pages; biaya per transaksi QRIS mengikuti payment gateway |
| Kompatibilitas | Browser mobile modern; aplikasi PWA |
| Maintainability | Migrasi SQL di repo, seed data, generated TypeScript types, kontrak API terdokumentasi, Postman collection, test otomatis |
| Offline | v1 online-first: tidak ada transaksi offline; backend menyiapkan `client_order_id` untuk antrian offline fase berikut |

## 10. Arsitektur & Pembagian Tanggung Jawab

### 10.1 Tech Stack (mengacu PDF arsitektur)

| Lapisan | Teknologi | Tanggung Jawab |
|---|---|---|
| Frontend & build | React + TypeScript + Vite (PWA) | FE |
| UI & styling | Tailwind CSS + shadcn/ui | FE |
| State & caching | Zustand + TanStack Query | FE |
| Database | Supabase PostgreSQL + RLS | BE |
| Realtime | Supabase Realtime (WebSocket) | BE (channel & event) + FE (subscribe) |
| Auth & Storage | Supabase Auth & Storage | BE (policy & role) + FE (form/upload) |
| Backend serverless | Supabase Edge Functions | BE |
| Payment gateway | **Midtrans** (default; sandbox saat pengembangan) — arsitektur siap diganti Xendit/Tripay | BE (integrasi QRIS + webhook) |
| Hosting frontend | Cloudflare Pages | FE/ops |

### 10.2 Deliverable Backend (kontrak untuk FE)

1. Skema database + migrasi SQL (tabel, relasi, constraint, index) dengan isolasi data per akun kasir.
2. Kebijakan RLS + matriks role.
3. Edge Functions untuk API bisnis, webhook Midtrans dan rekonsiliasi, serta RPC internal untuk operasi transaksional. Detail route tersedia di [kontrak API](API.md).
4. Spesifikasi Realtime: nama channel/topik dan event.
5. Storage bucket + policy gambar menu (maks 2 MB; JPG/PNG/WebP).
6. Seed data, generated TypeScript types, `.env.example`, Postman collection, dan dokumen kontrak API.

## 11. Asumsi & Pertanyaan Terbuka

**Keputusan yang sudah disepakati:**
1. **Multi-bisnis:** banyak pemilik usaha dapat mendaftar sebagai kasir; satu akun kasir = satu bisnis dengan data terisolasi.
2. Setiap bisnis otomatis memiliki satu **outlet default**; cafe memakai outlet default tersebut, kantin menambah outlet/tenant lain (warung A, B, C).
3. **Kantin adalah fokus/default produk v1**; cafe adalah skenario pendukung (QRIS saja).
4. **QRIS otomatis via payment gateway untuk keduanya** (kantin & cafe).
5. **Payment gateway:** **Midtrans Sandbox** untuk pengembangan awal. Produksi memerlukan aktivasi QRIS, konfigurasi penerima dana per bisnis, dan verifikasi tarif merchant.
6. **Tunai khusus kantin** (metode pembayaran diatur per bisnis) — pelanggan membayar di kasir pusat dengan menunjukkan/menyebut **nomor pesanan harian** `#0028`; kasir mencari nomor → "Terima Tunai".
7. Tombol **"Saya di kasir"** (opsional dipakai pelanggan) menandai order tunai agar tampil teratas dengan badge "Di kasir" + notifikasi kasir.
8. QR meja berlaku untuk cafe dan kantin; walk-in tersedia di kasir.
9. v1: satu bisnis memiliki satu akun login kasir (pemilik/operator).
10. Aktor "Operasional" di flowchart 2 adalah `staf_outlet`; satu akun staf terikat satu outlet/tenant, memiliki tampilan layar outlet sendiri, dan dapat melihat **riwayat sub-order outletnya**.
11. **Masa berlaku tagihan QRIS:** target 10 menit, dikonfirmasi pada uji Midtrans Sandbox.
12. **Gambar menu:** JPG/PNG/WebP, maksimal 2 MB.
13. **Dashboard kasir v1:** ringkasan sederhana (omzet hari ini tunai vs QRIS, jumlah order, order menunggu bayar, sub-order aktif per outlet, menu habis). Analitik lanjutan (grafik tren/perbandingan) fase 2.

**Validasi sebelum uji produksi:** buktikan pembayaran QRIS dari HP yang sama dengan aplikasi pembayaran yang ditargetkan (misalnya unggah gambar QR bila tersedia), masa berlaku sesuai konfigurasi, dan pencairan ke merchant yang benar. Detail implementasi ada di [desain backend](BACKEND-DESIGN.md).

## 12. Roadmap

| Fase | Cakupan |
|---|---|
| **Fase 1 — MVP** | Seluruh FR di bagian 7: multi-bisnis & akun, outlet default + tenant, menu, meja + QR, order pelanggan, QRIS dinamis otomatis via gateway, tunai dengan nomor pesanan & "Saya di kasir", POS kasir + walk-in, split & realtime outlet, status pesanan, stok, shift, laporan, ringkasan dashboard kasir, riwayat sub-order outlet, struk |
| **Fase 2** | Antrian offline; split settlement otomatis; analitik lanjutan (grafik tren); notifikasi eksternal; promosi/diskon; beberapa akun kasir per bisnis; aplikasi native |

## 13. Kriteria Penerimaan MVP (Definition of Done)

- [ ] Kasir dapat mendaftar, membuat/menambah outlet, kategori/menu (dengan gambar), meja + QR, melihat metode pembayaran, dan membuat akun staf outlet.
- [ ] Data antar akun kasir terisolasi: kasir A tidak dapat melihat data kasir B.
- [ ] Pelanggan dapat scan QR meja, memilih item dari beberapa outlet, checkout, dan menerima `order_no` + `order_token`.
- [ ] **QRIS:** checkout membuat tagihan QRIS dinamis; simulasi webhook sukses (sandbox) → order otomatis `lunas` → kasir menerima info realtime → sub-order muncul di layar tiap outlet < 1 detik.
- [ ] **QRIS kedaluwarsa:** status akhir gateway `expire` → order `kedaluwarsa`; pelanggan bisa order ulang. Webhook sukses yang terlambat untuk pembayaran sah tetap dapat diproses.
- [ ] **Tunai:** pelanggan checkout tunai → melihat nomor `#0028` → menekan "Saya di kasir" → order tampil teratas berbadge "Di kasir" di layar kasir → kasir cari/cocokkan → "Terima Tunai" → `lunas` → sub-order ke outlet.
- [ ] Staf outlet dapat memproses sub-order hingga selesai, atau menolak dengan alasan.
- [ ] Staf outlet dapat melihat riwayat sub-order outletnya dan tidak bisa melihat outlet lain.
- [ ] Toggle stok "habis" membuat item tidak bisa dipesan dan kasir menerima info realtime.
- [ ] Shift dapat dibuka/ditutup dengan ringkasan kas yang benar (tunai & QRIS terpisah).
- [ ] Laporan omzet per outlet & riwayat transaksi sesuai data transaksi.
- [ ] Ringkasan dashboard kasir menampilkan omzet hari ini, order menunggu bayar, dan sub-order aktif per outlet.
- [ ] Uji akses: staf outlet A tidak dapat melihat data outlet B; pelanggan tanpa token tidak dapat melihat order; pelanggan tidak dapat memalsukan harga; webhook gateway tanpa signature valid ditolak.
- [ ] Retry checkout dengan `client_order_id` sama dan webhook ganda tidak menghasilkan order/pembayaran ganda.

## 14. Referensi

- `Flowchart.docx` / `Flowchart.pdf` — 3 diagram alur (Kasir, Operasional, Pelanggan).
- `Rencana Arsitektur & Tech Stack Sistem POS Multi-Outlet (1).pdf` — arsitektur & tech stack.
