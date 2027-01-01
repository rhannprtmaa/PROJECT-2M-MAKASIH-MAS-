# MultiPOS — backend

Fondasi Supabase untuk kasir kantin dan cafe. Tahap 1 mencakup 15 tabel aplikasi, isolasi bisnis dan outlet melalui RLS, bucket `menu-images`, registrasi bisnis setelah verifikasi email, serta profil kasir dan staf. Tahap 2 menambahkan pengelolaan outlet, kategori, menu, meja + token QR, akun staf outlet lewat Auth Admin, dan endpoint publik resolve menu. Tahap 3 menambahkan alur tunai end-to-end: shift kasir, checkout meja dan walk-in dengan nomor harian WIB, "Saya di kasir", konfirmasi tunai, void, antrean dan riwayat sub-order outlet, struk, dashboard, dan laporan penjualan. QRIS, webhook Midtrans, dan Realtime menyusul pada tahap berikutnya.

[PRD](docs/PRD.md) · [Desain dan ERD](docs/BACKEND-DESIGN.md) · [Kontrak API](docs/API.md)

## Tes lokal

Gunakan Node.js 22, npm dan Docker Desktop dengan Linux containers. Supabase CLI dan Deno dipasang sebagai dependensi proyek. Dari direktori repo:

```sh
npm ci
npm run check
npm test
npm run test:lite
```

`test:lite` cocok jika ruang drive Docker terbatas. Tes ini butuh port `127.0.0.1:54321` kosong. PostgreSQL 17, Supabase Auth, dan PostgREST berjalan di container sementara. Handler `pos-api` berjalan dengan Deno. Tes menerapkan migrasi dari nol, memuat seed, memeriksa constraint dan RLS, lalu melakukan login dan request HTTP dengan JWT asli. Setelah tes selesai, container dan data uji dihapus.

Tes ringan memakai tabel tiruan untuk metadata Storage dan router lokal untuk meneruskan HTTP. Untuk menguji gateway, Supabase Edge Runtime, dan Storage secara lengkap gunakan stack CLI di bawah. Jangan jalankan kedua mode sekaligus.

## Menjalankan Supabase lokal untuk integrasi

Pastikan drive tempat Docker menyimpan image punya cukup ruang. Di Windows, Docker Desktop → **Settings → Resources → Advanced → Disk image location** menampilkan lokasi tersebut jika tersedia pada versi yang dipakai. Jalankan:

```sh
npx supabase start
npx supabase status
npm run test:db
npm run test:local
```

`test:db` menjalankan pemeriksaan SQL di dalam transaksi yang di-rollback. `test:local` memakai akun `baru` untuk onboarding bisnis bernama `Uji` di database lokal. Gunakan `npx supabase stop` setelah selesai. Untuk mengulang migrasi dan seed dari awal, `npx supabase db reset` **menghapus data database lokal**. Hindari opsi `--remote` untuk seluruh langkah pengujian.

- URL API: `http://127.0.0.1:54321/functions/v1/pos-api/v1`. Cek `GET /health`. Gunakan publishable key lokal dari `npx supabase status` sebagai header `apikey`. Jangan bagikan output lengkap perintah itu.
- Registrasi mandiri: verifikasi email di `http://127.0.0.1:54324`, lalu login dan panggil `POST /business/onboarding`. Endpoint `GET /me` dan onboarding memerlukan `Authorization: Bearer <access_token>`.
- Login uji: gunakan contoh [request Auth di Postman](docs/API.md#4-verifikasi-dengan-postman-sebelum-fe-siap). Akun seed sudah terverifikasi. Semua memakai kata sandi dummy `Multipos-local-1!`, khusus lokal.
- Origin browser default: `http://localhost:5173` dan `http://127.0.0.1:5173`. Jika perlu, salin `supabase/functions/.env.example` ke `supabase/functions/.env` dan atur `POS_ALLOWED_ORIGINS`.
- Tahap 2 memakai endpoint `/v1/outlets`, `/v1/categories`, `/v1/menu-items`, `/v1/tables`, `/v1/staff`, dan publik `/v1/menu/resolve`. Akun staf dibuat lewat Supabase Auth Admin sehingga server Edge Function membutuhkan service role key dari environment Supabase (lokal otomatis tersedia; staging atur secret bila perlu). Detail kontrak ada di [docs/API.md](docs/API.md).
- Tahap 3 memakai endpoint kasir `/v1/shifts`, `/v1/orders`, `/v1/sub-orders`, `/v1/dashboard`, `/v1/reports/sales`, endpoint kasir walk-in `POST /v1/orders/walk-in`, dan endpoint publik `POST /v1/orders/checkout`, `GET /v1/order-status`, serta `POST /v1/order-status/request-cashier` dengan header `X-Order-Token`. Checkout QRIS dan void QRIS baru aktif setelah integrasi Midtrans tahap berikutnya.
- Studio, Realtime, dan Analytics dimatikan di konfigurasi lokal Tahap 1 untuk menghemat sumber daya.

| Akun lokal | Cakupan |
|---|---|
| `kasir.kantin@example.test` | Kantin Demo: outlet default, Warung A, Warung B |
| `kasir.cafe@example.test` | Cafe Demo: satu outlet default |
| `staf.a@example.test`, `staf.b@example.test` | Masing-masing hanya Warung A atau Warung B |
| `baru@example.test` | Akun terverifikasi untuk tes onboarding |

## Staging

Gunakan `npx supabase login` di terminal pribadi lalu `npx supabase link --project-ref <project-ref>`. Link menghubungkan CLI ke proyek; migrasi dan fungsi dirilis terpisah setelah review. Jangan unggah seed lokal ke hosted dan jangan simpan password, token login, atau server key di Git.
