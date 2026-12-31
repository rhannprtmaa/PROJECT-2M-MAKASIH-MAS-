# POS Basic — Profil Brand & Blog

Landing page profil brand dan blog untuk layanan **POS Basic** (POS untuk
kantin kampus hingga kafe). Situs ini bukan aplikasi POS: fokusnya
memperkenalkan layanan, menampilkan **3 paket (Reguler, Enterprise, Premium)**,
mengarahkan calon pelanggan ke **WhatsApp**, dan menjadi rumah bagi artikel
blog.

Dokumen kebutuhan lengkap ada di [`docs/PRD-blog-landing-page.md`](docs/PRD-blog-landing-page.md),
sedangkan panduan desain untuk manusia & AI ada di [`docs/design.md`](docs/design.md).
Desain acuan ada di [`design/pos-basic-blog.figcraft`](design/pos-basic-blog.figcraft)
dengan preview PNG di `design/preview/`.

## Fitur

- **Landing page**: hero, tentang produk, 6 keunggulan, 3 paket layanan
  (Enterprise ditonjolkan di tengah), alur 4 langkah, FAQ, 3 artikel terbaru,
  CTA WhatsApp, footer, tombol WhatsApp mengambang.
- **Blog** (`/blog`): pencarian (debounce, sinkron ke URL), filter kategori,
  artikel unggulan, grid artikel, loading skeleton, empty state, dan error state.
- **Detail artikel** (`/blog/:slug`): konten Markdown-lite (heading, daftar,
  kutipan, bold/italic), meta penulis, artikel terkait, CTA WhatsApp, JSON-LD.
- **Halaman lain**: kebijakan privasi dan halaman 404.
- **Konten**: Supabase PostgreSQL + RLS + Storage (opsional); tanpa env
  Supabase, situs memakai 6 artikel contoh lokal.
- **PWA**: manifest, ikon, service worker, dan offline shell lewat
  `vite-plugin-pwa`.
- **SEO**: title & meta dinamis, canonical, Open Graph, `robots.txt`,
  `sitemap.xml`.

## Tech stack

| Lapisan | Teknologi |
| --- | --- |
| Frontend & build | React 19 + TypeScript + Vite 8 |
| Routing | React Router 7 |
| UI & styling | Tailwind CSS 4 + komponen shadcn/ui |
| Font | Geist Variable (`@fontsource-variable/geist`, self-hosted) |
| State & data | TanStack Query + Zustand (tersedia untuk UI state) |
| Backend | Supabase (PostgreSQL + RLS + Storage) |
| Hosting | Cloudflare Pages |
| PWA | vite-plugin-pwa |

## Menjalankan

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + build produksi ke dist/
npm run preview
npm run lint
npm run typecheck
```

## Environment

Salin `.env.example` menjadi `.env`, lalu isi:

| Variabel | Keterangan |
| --- | --- |
| `VITE_SUPABASE_URL` | URL project Supabase |
| `VITE_SUPABASE_ANON_KEY` | Anon/publishable key Supabase |
| `VITE_SITE_URL` | URL publik situs (canonical/OG/sitemap) |
| `VITE_WHATSAPP_NUMBER` | Nomor WhatsApp CTA, format internasional tanpa `+` |

Selama `VITE_SUPABASE_*` kosong, aplikasi memakai data contoh lokal dan tidak
membuat client Supabase.

### Placeholder yang perlu diganti sebelum rilis

- **Nomor WhatsApp** — default `628000000000` di `VITE_WHATSAPP_NUMBER` atau
  `src/config/site.ts`.
- **Harga & fitur paket** — `src/features/landing/data/packages.ts` (harga
  sementara `Rp—`).
- **Domain** — `VITE_SITE_URL`, `public/robots.txt`, dan `public/sitemap.xml`.
- **Nama brand** — `src/config/site.ts` (sementara POS Basic).

## Konten & Supabase

Tanpa admin panel: artikel dikelola lewat **Supabase Studio**. Jalankan SQL
berikut di SQL Editor Supabase (atau lewat Supabase CLI):

1. `supabase/migrations/20261231000001_blog_schema.sql` — tabel `blog_posts`,
   trigger `updated_at`, RLS, bucket Storage `blog-covers`.
2. `supabase/seed.sql` — 6 artikel contoh (opsional, aman dijalankan ulang).

Aturan akses:

- Anon/authenticated hanya bisa `SELECT` `blog_posts` dengan `published = true`.
- Tidak ada policy tulis untuk anon; perubahan konten lewat Studio/service role.
- Bucket `blog-covers` public read; upload dilakukan lewat Studio.

Kolom `cover_url` bersifat opsional. Bila kosong, kartu artikel memakai cover
visual otomatis sesuai kategori.

## Struktur folder

```
.
├── design/                         # file FigCraft + preview PNG
├── docs/
│   ├── PRD-blog-landing-page.md    # PRD
│   └── design.md                   # panduan desain untuk manusia & AI
├── public/                         # favicon, ikon PWA, robots, sitemap, _redirects
├── src/
│   ├── components/
│   │   ├── layout/                 # header, footer, root layout, WhatsApp float
│   │   ├── seo/                    # pengatur meta & JSON-LD
│   │   └── ui/                     # button, badge, input, card, icons
│   ├── config/site.ts              # identitas situs, WhatsApp, link paket
│   ├── features/
│   │   ├── blog/
│   │   │   ├── api/                # ambil artikel dari Supabase / fallback lokal
│   │   │   ├── components/         # post card, featured card, cover, markdown
│   │   │   ├── data/               # 6 artikel contoh
│   │   │   ├── hooks/              # usePosts (TanStack Query)
│   │   │   └── lib/                # format, filter, parser markdown
│   │   └── landing/
│   │       ├── components/         # section-section landing
│   │       └── data/               # paket, fitur, alur, FAQ
│   ├── hooks/                      # useDebouncedValue
│   ├── lib/                        # supabase client, query client, utils
│   ├── pages/                      # Home, Blog, Article, Privacy, 404
│   ├── types/                      # tipe BlogPost & kategori
│   ├── App.tsx
│   ├── index.css                   # token Gerabah + Tailwind v4
│   └── main.tsx
├── supabase/
│   ├── migrations/                 # skema + RLS + storage
│   ├── seed.sql                    # 6 artikel contoh
│   └── functions/                  # (kosong; tidak dipakai di MVP)
└── ...
```

## Desain

- Palet **Gerabah**: Utama `#A43C23`, Aksen `#FFC184`, Aksen lembut `#FFD6AD`,
  Pilihan `#F9DFCB`, Latar `#FFF7ED`, Teks `#371F18`.
- Font **Geist Variable**, radius tombol 10 px, area sentuh minimum 44 px.
- Arah visual, token, aturan paket, Trend Radar, dan checklist AI ada di
  [`docs/design.md`](docs/design.md).

## Deploy (Cloudflare Pages)

- Build command: `npm run build`
- Output directory: `dist`
- Tambahkan environment variables di dashboard Cloudflare Pages.
- `public/_redirects` sudah menyediakan fallback SPA (`/* /index.html 200`).
- Cloudflare Web Analytics dapat diaktifkan dari dashboard Cloudflare.

## Dokumen acuan

- `Panduan-POS-Basic.pdf` — panduan desain.
- `Rencana Arsitektur & Tech Stack Sistem POS Multi-Outlet (1).pdf` — acuan arsitektur.
- `docs/PRD-blog-landing-page.md` — PRD yang berlaku.
- `docs/design.md` — panduan desain & arah modern-editorial untuk manusia dan AI.
