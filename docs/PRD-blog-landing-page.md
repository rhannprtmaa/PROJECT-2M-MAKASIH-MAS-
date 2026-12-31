# PRD — Website Profil Brand & Blog POS Basic

**Versi:** 1.0  
**Status:** disetujui untuk implementasi; data bertanda TBD memakai placeholder  
**Produk:** layanan POS untuk kantin kampus hingga kafe  
**Bentuk:** landing page profil brand + blog (bukan aplikasi POS)  
**Acuan:** `Rencana Arsitektur & Tech Stack Sistem POS Multi-Outlet (1).pdf`, `Panduan-POS-Basic.pdf`, `design/pos-basic-blog.figcraft`

## 1. Ringkasan

Website ini adalah wajah publik brand **POS Basic**: memperkenalkan layanan POS untuk kantin kampus sampai kafe, menunjukkan keunggulan dan 3 paket layanan, serta menjadi rumah bagi blog edukasi. Semua jalur konversi utama diarahkan ke **WhatsApp**. Tidak ada aplikasi POS dan tidak ada admin panel di dalam situs ini.

## 2. Tujuan & Non-Tujuan

**Tujuan**
- Menjelaskan siapa brand dan masalah yang diselesaikan untuk kantin kampus–kafe.
- Menampilkan **3 paket layanan**: Reguler, Enterprise, Premium.
- Menjadi pusat konten blog (edukasi + SEO) yang mendukung kredibilitas brand.
- Mengarahkan pengunjung ke WhatsApp untuk konsultasi/berlangganan.
- Ringan, cepat, responsif, dan biaya operasional awal minimal.

**Non-tujuan (MVP)**
- Aplikasi kasir/POS, QR table ordering, manajemen outlet, pembayaran.
- Admin panel di dalam situs.
- Form kontak/leads di database (CTA utama WhatsApp; form bisa ditambah nanti).
- Newsletter, komentar, multi-bahasa, dark mode, aplikasi native.

## 3. Target Pengguna

| Peran | Kebutuhan |
| --- | --- |
| Pengelola kantin kampus | Cara praktis mencatat & melayani pesanan |
| Pemilik kafe / kedai | POS yang tidak ribet dan cocok untuk skala kecil–menengah |
| Pengelola beberapa outlet/kantin | Paket yang bisa tumbuh sesuai kebutuhan |
| Pembaca blog | Panduan operasional, teknologi, pembayaran, studi kasus |

## 4. Ruang Lingkup MVP

**Halaman publik**
- `/` — Landing profil brand
  - Header: logo, navigasi (Tentang, Keunggulan, Paket, Blog, FAQ), tombol WhatsApp
  - Hero: headline value proposition + CTA WhatsApp + tombol sekunder "Lihat Paket"
  - Tentang produk
  - Keunggulan (4–6 poin)
  - **Paket layanan (3 kartu)** urutan **Reguler – Enterprise – Premium**; Enterprise di tengah & ditonjolkan; tombol tiap paket → WhatsApp dengan pesan otomatis
  - Alur bekerja singkat (4 langkah)
  - FAQ singkat
  - Artikel terbaru (3 kartu)
  - CTA akhir WhatsApp
  - Footer: kontak, navigasi, kebijakan privasi
  - Tombol WhatsApp mengambang (terutama mobile)
- `/blog` — daftar artikel: pencarian, filter kategori, jumlah artikel, artikel unggulan, loading/empty/error state
- `/blog/:slug` — detail artikel: isi, penulis, tanggal, durasi baca, artikel terkait, CTA WhatsApp
- `/kebijakan-privasi` — teks statis
- Halaman 404

### Paket layanan

| | **Reguler** | **Enterprise** ⭐ ditonjolkan | **Premium** |
| --- | --- | --- | --- |
| Cocok untuk | Kantin/kafe yang baru mulai | Multi-outlet / kebutuhan khusus | Kafe/kantin yang ingin tampilan lebih berkarakter |
| Desain guide (seluruh program POS) | Default produk | **Bebas request** (custom) | **Pilihan** dari beberapa desain guide yang tersedia |
| Fitur operasional | Fitur inti | Fitur inti + semua pilihan modul | Fitur inti + pilihan modul tertentu |
| Posisi di landing | Kiri | **Tengah + highlighted** | Kanan |
| CTA | WhatsApp | WhatsApp (konsultasi) | WhatsApp |

- Urutan kartu di landing: Reguler — **Enterprise** — Premium. Enterprise memakai badge "Untuk Kebutuhan Khusus" dan tampil paling menonjol.
- Harga **ditampilkan** di kartu paket. Nominal dan periode masih TBD dan memakai placeholder di konfigurasi.
- Pesan WhatsApp otomatis per paket:
  - Reguler: *"Halo, saya tertarik dengan Paket Reguler POS Basic."*
  - Premium: *"Halo, saya tertarik dengan Paket Premium POS Basic."*
  - Enterprise: *"Halo, saya ingin konsultasi Paket Enterprise POS Basic."*

### Fitur blog
- Kategori: `Panduan`, `Operasional`, `Arsitektur`, `Pembayaran`, `Studi Kasus`
- Artikel terkait: kategori sama, maks. 3
- Konten relevan ke POS untuk kantin kampus–kafe (bukan dokumentasi aplikasi)
- Konten dikelola lewat **Supabase Studio** (tanpa UI admin)

### SEO & teknis
- Meta dinamis per halaman, canonical, Open Graph, sitemap.xml, robots.txt, JSON-LD Article
- PWA installable + offline shell
- Cloudflare Web Analytics (diaktifkan dari dashboard Cloudflare)

## 5. Alur Utama

1. **Prospek:** buka `/` → pahami produk → lihat keunggulan & 3 paket → klik WhatsApp (pesan otomatis sesuai paket) → chat.
2. **Pembaca:** buka `/blog` → cari/filter → baca artikel → klik artikel terkait → CTA WhatsApp.
3. **Pengelola konten:** edit/tambah artikel lewat **Supabase Studio** (SQL/Table Editor + upload cover ke Storage).

## 6. Arsitektur & Tech Stack

| Lapisan | Teknologi |
| --- | --- |
| Frontend | React 19 + TypeScript + Vite + React Router |
| Styling/UI | Tailwind CSS 4 + komponen shadcn/ui |
| State | Zustand (UI) + TanStack Query (artikel, cache) |
| Backend | Supabase PostgreSQL + RLS, Storage cover |
| Auth | Tidak dipakai di MVP (tanpa admin panel) |
| Hosting | Cloudflare Pages |
| PWA | vite-plugin-pwa |

### Model data

- `blog_posts`: `id`, `slug` (unik), `title`, `excerpt`, `content`, `category`, `author`, `reading_minutes`, `published`, `featured`, `cover_url`, `published_at`, `created_at`, `updated_at`
- `blog_covers`: bucket Storage, public read
- Tidak ada tabel `leads` di MVP.

**RLS:** anon hanya bisa `SELECT` `blog_posts` dengan `published = true`; seluruh penulisan konten lewat Supabase Studio/kredensial server, bukan dari client. Storage public read.

**Fallback lokal:** bila `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` belum diisi, situs memakai 6 artikel contoh di `src/features/blog/data/`.

## 7. Desain

- Palet **Gerabah**: Utama `#A43C23`, Aksen `#FFC184`, Pilihan `#F9DFCB`, Latar `#FFF7ED`, Teks `#371F18`; teks sekunder `#7A5A4E`; border `#EDD9C8`.
- Font **Geist Variable** (`@fontsource-variable/geist`), angka tabular untuk harga.
- Gaya: landing SaaS modern yang hangat dan bersih — hero besar + mockup antarmuka, kartu membulat, spacing lega, 3 kartu paket dengan Enterprise di tengah, FAQ accordion, kartu artikel editorial.
- Aturan sentuh & aksesibilitas: area sentuh ≥ 44 px, tombol/input utama 48 px, radius tombol 10 px, fokus terlihat 3 px.
- Warna status mengikuti panduan: Menunggu pembayaran, Lunas, Sedang disiapkan, Gagal menyimpan.
- Acuan visual: `design/pos-basic-blog.figcraft` + preview di `design/preview/`.

## 8. Non-Fungsional

- Responsif 320–639 px (tepi 16 px), 640–1023 px (tepi 24 px), ≥1024 px (konten maks. 1152 px, tepi 32 px).
- WCAG 2.1 AA, navigasi keyboard, kontras ≥ 4,5:1.
- Lighthouse mobile Performance/Accessibility/Best Practices/SEO ≥ 90.
- Keamanan: hanya `VITE_SUPABASE_ANON_KEY` di client, RLS aktif, tidak ada rahasia di client.
- SEO: heading hierarkis, meta dinamis, sitemap.

## 9. Metrik Keberhasilan

- Jumlah klik CTA WhatsApp (terutama per paket).
- Kunjungan `/blog`, artikel terpopuler, pencarian tanpa hasil.
- Kualitas teknis: Lighthouse ≥ 90, tanpa error console di produksi.

## 10. Milestone

1. **Fase 0 — Revisi desain:** update FigCraft ke landing profil brand + 3 paket + FAQ, CTA WhatsApp.
2. **Fase 1 — Fondasi:** skema Supabase + RLS + Storage, seed 6 artikel, env.
3. **Fase 2 — Landing:** implementasi seluruh section + CTA WhatsApp.
4. **Fase 3 — Blog:** list, search, filter, detail, artikel terkait, SEO.
5. **Fase 4 — PWA, analytics, QA, deploy Cloudflare Pages.**

## 11. Data Placeholder (TBD)

| Item | Nilai sementara | Cara mengganti |
| --- | --- | --- |
| Nomor WhatsApp | `628000000000` | `VITE_WHATSAPP_NUMBER` di `.env` atau `src/config/site.ts` |
| Harga paket | `Rp—` + periode | `src/features/landing/data/packages.ts` |
| Fitur/modul tiap paket | Draf di data packages | `src/features/landing/data/packages.ts` |
| Nama brand | `POS Basic` | `src/config/site.ts` |
| Testimoni/klien | Belum ditampilkan | tambah section saat data tersedia |
| Domain | `VITE_SITE_URL` | `.env` produksi |

## 12. Definisi Selesai

- Landing, Blog, Detail Artikel, Kebijakan Privasi, dan 404 berfungsi di desktop & mobile.
- 3 paket tampil dengan urutan Reguler–Enterprise–Premium dan seluruh CTA mengarah ke WhatsApp.
- Pencarian & filter kategori blog berfungsi, termasuk empty/error state.
- Artikel dapat berasal dari Supabase (bila env terisi) atau data contoh lokal.
- SEO dasar, sitemap, robots.txt, PWA manifest, dan build produksi lolos.
