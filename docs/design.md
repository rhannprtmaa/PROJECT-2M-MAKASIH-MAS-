# Design Guide — Website Profil Brand & Blog POS Basic

**Versi:** 1.0  
**Tanggal:** 31 Desember 2026  
**Status:** Panduan desain utama untuk manusia dan AI  
**Cakupan:** Landing page profil brand dan blog POS Basic (bukan aplikasi POS)  
**Acuan:** `docs/PRD-blog-landing-page.md`, `design/pos-basic-blog.figcraft`, `design/preview/`, dan implementasi di `src/`

> **Ringkasan untuk AI:** Bangun halaman dan komponen POS Basic dengan fondasi visual Gerabah + Geist yang hangat dan terpercaya, lalu susun komposisinya dengan arah **modern-editorial ekspresif**: tipografi besar, layout asimetris, bento grid, materialitas hangat, motion halus, dan bukti produk yang nyata. Wajib berorientasi konversi WhatsApp dan lolos WCAG 2.1 AA.

---

## 0. Cara AI Menggunakan Dokumen Ini

### Hierarki acuan

1. **PRD** — mengatur ruang lingkup, fitur wajib, data, dan non-tujuan.
2. **`docs/design.md` (dokumen ini)** — mengatur bahasa visual, komposisi, komponen, copy, dan batasan pengalaman.
3. **`design/pos-basic-blog.figcraft` + `design/preview/`** — referensi visual dasar.
4. **Implementasi `src/`** — baseline yang sudah berjalan dan lolos QA; bukan batas atas kreativitas.

Jika terjadi konflik: **PRD menang untuk kebutuhan fungsional**, dokumen ini menang untuk keputusan visual dan UX.

### Tiga tingkat aturan

- **WAJIB** — tidak boleh dilanggar (token warna, urutan paket, CTA WhatsApp, aksesibilitas, struktur konten inti).
- **BOLEH DIEKSPLORASI** — komposisi, skala tipografi, bento grid, ornamen, dan motion boleh dikembangkan selama lolos checklist.
- **DILARANG** — anti-pattern yang membuat desain keluar dari brand atau merusak keterbacaan/konversi.

### Aturan eksplorasi modern

- Ambil **maksimal 2 pola** dari Bagian 3 per section dan **maksimal 1 tren eksperimental** dari Bagian 4 per halaman.
- Eksplorasi dilakukan pada **komposisi dan penyajian**, bukan pada identitas inti: palet Gerabah, font Geist, logo, CTA WhatsApp, dan urutan paket tetap.
- Desain yang “modern” harus tetap **jelas, tenang, cepat, dan mudah dipindai** — bukan ramai atau penuh efek.
- Jika diminta membuat halaman/section baru, ikuti **resep eksekusi AI** di Bagian 9.

---

## 1. Kepribadian & Prinsip Desain

POS Basic adalah layanan POS untuk **kantin kampus, kafe, kedai, dan multi-outlet**. Situs ini adalah **wajah brand + rumah konten edukasi**, bukan dasbor aplikasi.

**Kata kunci:** hangat, terpercaya, praktis, editorial, percaya diri, manusiawi.

**Kalimat arah visual:**  
> Bayangkan majalah bisnis yang hangat bertemu produk SaaS modern — blok warna tanah, tipografi tegas, ruang lega, kartu produk yang terasa nyata, dan detail kecil yang membuat antarmuka terasa hidup.

### Empat prinsip utama

1. **Hangat dan membumi** — palet Gerabah, permukaan krem, garis tipis, dan aksen oranye lembut. Hindari kesan korporat dingin atau futuristik generik.
2. **Editorial dan percaya diri** — headline besar, kontras skala kuat, komposisi asimetris, nomor indeks, dan ritme visual yang sengaja dirancang.
3. **Jelas dan praktis** — setiap section menjawab satu pertanyaan pengunjung dan mengarah ke langkah berikutnya. Tidak ada hiasan yang mengalahkan pesan.
4. **Konversi yang manusiawi** — CTA utama selalu **WhatsApp** dengan pesan yang sesuai konteks; tanpa form berlapis, tanpa tekanan berlebihan.

### Yang bukan identitas POS Basic

- Startup AI ungu dengan gradient neon dan glow.
- Template SaaS generik berisi tiga kartu ikon identik di semua section.
- Desain korporat perbankan yang kaku dan dingin.
- Website restoran penuh foto stok makanan.
- Aplikasi POS/dasbor internal — situs ini tidak menampilkan fitur akun atau login.

---

## 2. Design Tokens — Fondasi Wajib

Token didefinisikan di `src/index.css` (`@theme`). Jangan memakai nilai warna acak di luar tabel ini tanpa persetujuan eksplisit.

### 2.1 Warna

| Token | Hex | Peran |
| --- | --- | --- |
| `canvas` | `#FFF7ED` | Latar utama halaman |
| `ink` | `#371F18` | Teks utama, latar paling gelap |
| `primary` | `#A43C23` | Warna brand utama, CTA primer, panel gelap |
| `primary-deep` | `#83301C` | Hover CTA primer, gradasi gelap |
| `accent` | `#FFC184` | Aksen hangat, badge, dekorasi, teks besar di atas primary |
| `accent-soft` | `#FFD6AD` | Teks kecil/label di atas latar primary (pengganti accent untuk teks kecil) |
| `accent-deep` | `#3D1D0E` | Teks di atas latar accent |
| `tint` | `#F9DFCB` | Latar panel hangat, chip, kartu statistik |
| `tint-soft` | `#FBEADF` | Latar section alternatif |
| `line` | `#EDD9C8` | Border standar |
| `line-soft` | `#F4E3D6` | Border/divider halus |
| `muted` | `#7A5A4E` | Teks sekunder |
| `white` | `#FFFFFF` | Kartu, permukaan terang |

**Aturan pemakaian warna**

- Komposisi umum: **canvas/putih dominan**, blok **primary** untuk bidang penekanan, **accent** hanya sebagai aksen (≤10% area pandang).
- Latar section boleh bergantian: `canvas` → `tint-soft` → `canvas` → panel `primary` → `tint`.
- Di atas latar `primary`, teks kecil wajib memakai `white`, `canvas`, `tint`, atau `accent-soft`. **Jangan memakai `accent` (#FFC184) untuk teks di bawah 24px atau di bawah 19px bold** karena kontrasnya hanya 4,07:1.
- Status di mockup UI (mis. “Sedang disiapkan”) memakai warna semantik yang lolos kontras, seperti `#E2F0FA` dengan teks `#1E536D`. Warna status bukan warna brand utama.
- Dilarang: gradient ungu/biru ala AI, neon, warna pelangi, hitam pekat `#000`, atau teks abu-abu di atas warna hangat tanpa cek kontras.

### 2.2 Tipografi

Satu keluarga font: **Geist Variable** (`@fontsource-variable/geist`). Weight yang dipakai: 400, 500, 600, 700. Angka harga, metrik, dan nomor urut wajib memakai `tabular-nums`.

| Peran | Ukuran (mobile → desktop) | Weight | Line-height | Tracking |
| --- | --- | --- | --- | --- |
| Display / H1 hero | 40 → 52 → 60px | 700 | 1.06 | -0.04em |
| H1 halaman | 38 → 48 → 54px | 700 | 1.08 | -0.035em |
| H1 artikel | 34 → 46 → 52px | 700 | 1.08 | -0.035em |
| H2 section | 32 → 38–40px | 700 | 1.10–1.12 | -0.03em |
| H3 kartu | 18–19px (unggulan 24–32px) | 600 | 1.30–1.40 | -0.01em s.d. -0.03em |
| Body utama | 15–17px | 400 | 1.55–1.75 | 0 |
| Body kecil / meta | 12–14px | 400–500 | 1.45–1.65 | 0 |
| Label section | 11–12px uppercase | 600 | 1.0–1.4 | 0.12–0.16em |
| Harga | 36px | 700 | 1.0 | -0.03em, tabular |
| Nomor indeks dekoratif | 84px–170px | 700 | 1.0 | -0.06em |

**Eksplorasi modern yang diizinkan**

- Headline hero boleh diperbesar hingga **72–96px di desktop** (minimum 40px di mobile) selama panjang baris terkendali (idealnya 2–3 baris) dan CTA tetap terlihat di layar pertama.
- Gunakan kontras skala yang berani: display besar berdampingan dengan label kecil uppercase dan body yang tenang.
- Paragraf bacaan dibatasi **60–70 karakter per baris**; body artikel maksimal 760px.
- Judul memakai **sentence case**; label kecil memakai **UPPERCASE** dengan tracking renggang. Jangan memakai ALL CAPS untuk paragraf atau judul panjang.

### 2.3 Bentuk, bayangan, dan material

| Elemen | Radius | Catatan |
| --- | --- | --- |
| Tombol & input | `10px` | Konsisten di seluruh situs |
| Icon tile kecil | `14px` | Kotak ikon 44–48px |
| Cover artikel | `14px` | Di dalam kartu |
| Kartu artikel | `18px` | Kartu unggulan `24px` |
| Kartu paket | `24px` | — |
| Panel besar / CTA | `28px` | Boleh `overflow-hidden` untuk ornamen |
| Chip / filter / badge | full (pill) | — |
| Avatar & tombol ikon bulat | full | — |

- Bayangan hangat, lembut, dan tidak pekat:
  - `shadow-card`: `0 24px 60px -28px rgb(55 31 24 / 0.35)`
  - `shadow-soft`: `0 20px 48px -24px rgb(55 31 24 / 0.22)`
- Ornamen yang sudah menjadi bahasa brand: lingkaran besar, kotak membulat `rounded-[16–24px]`, titik kecil, **dot grid** (`bg-dots`), nomor indeks besar, garis tipis, dan kartu struk/pesanan.
- Grain/noise halus boleh dipakai sebagai tekstur latar (opacity ≤3–4%, CSS ringan), tetapi tidak boleh mengurangi kontras teks.
- Jangan menumpuk bayangan, border tebal, dan blur pada elemen yang sama.

### 2.4 Spacing, container, dan grid

- **Container:** `max-w-[1216px]`, padding `16px` (mobile) → `24px` (`sm`) → `32px` (`lg`). Lebar konten efektif desktop ±1152px.
- **Ritme vertikal section landing:** `py-20` mobile, `lg:py-28` desktop. Antar-elemen dalam section: 16 / 24 / 32 / 48 / 64px.
- **Grid editorial desktop:** 12 kolom, gap 24–48px. Komposisi asimetris yang disarankan: `5/7`, `7/5`, `4/8`, atau `8/4`. Hindari 50/50 terus-menerus.
- **Breakpoint:** `sm 640px`, `md 768px`, `lg 1024px`, `xl 1280px`.
- **Anchor scroll:** section ber-anchor memakai `scroll-mt-24`; offset header sticky 72–80px.
- **Mobile:** satu kolom, CTA penuh (`w-full`) di layar sempit, tidak boleh ada horizontal overflow pada 320–390px.

---

## 3. Arah Modern-Editorial Ekspresif

Ini adalah **default untuk desain baru atau redesain section** yang diminta AI. Jangan mengubah semuanya sekaligus; pilih pola yang paling menguatkan pesan.

### 3.1 Enam pola inti

1. **Komposisi asimetris & editorial**
   - Pecah grid menjadi kolom tidak seimbang (mis. teks 5 kolom, visual 7 kolom) dengan elemen visual yang sedikit menonjol keluar dari grid.
   - Gunakan label kecil uppercase, headline besar, dan garis tipis sebagai pemisah — bukan kotak di setiap elemen.
   - Sisakan ruang kosong dengan sengaja; jangan mengisi setiap celah dengan dekorasi.

2. **Bento storytelling**
   - Susun informasi dalam modul dengan **ukuran berbeda**: satu modul utama (hero/statistik/UI) + modul pendukung.
   - Setiap kartu harus punya peran berbeda (angka, kutipan, mockup, langkah, kategori) — bukan enam kartu identik.
   - Di mobile, bento menjadi satu kolom dengan urutan baca yang jelas.

3. **Tipografi sebagai visual utama**
   - Headline boleh menjadi elemen grafis terbesar di section.
   - Gunakan satu kata/frasa beraksen `primary` di dalam headline untuk penekanan (seperti hero saat ini).
   - Manfaatkan angka besar, label bernomor `01 / 02 / 03`, dan metadata kecil untuk nuansa editorial.

4. **Blok warna & materialitas hangat**
   - Gunakan bidang warna penuh (panel `primary`, `tint`, `tint-soft`) untuk memecah ritme halaman.
   - Ornamen dibangun dari bentuk geometris brand: lingkaran, kotak membulat, dot grid, garis tipis.
   - Hindari glassmorphism di kartu; blur hanya boleh pada header sticky atau overlay fungsional.

5. **Gerak halus yang punya tujuan**
   - Micro-interaction: hover tombol 200ms, kartu terangkat 2–4px, panah bergeser 2px, chevron FAQ berputar 45°.
   - Scroll reveal: opacity + `translateY(8–16px)`, durasi 400–600ms, sekali jalan, tanpa delay berlebihan.
   - Efek dekoratif lambat (mis. `float-slow` 7s) hanya untuk elemen kecil non-esensial.
   - **Wajib** menghormati `prefers-reduced-motion`.

6. **Bukti produk yang nyata**
   - Gunakan mockup UI yang dibangun dengan HTML/CSS/SVG: kartu pesanan, status “Sedang disiapkan”, struk total, notifikasi “Terkirim ke dapur”, layar antrean, QR meja.
   - Tampilkan detail operasional yang spesifik (nama menu, outlet, meja, nominal, waktu) agar terasa nyata.
   - Jangan memakai screenshot dashboard gelap generik atau foto stok orang sedang memegang tablet.

### 3.2 Peran visual & kepadatan

- Setiap section hanya punya **satu pesan utama** dan **satu CTA utama**.
- Above the fold wajib memuat: identitas/janji nilai, minimal satu CTA WhatsApp, dan satu petunjuk langkah berikutnya (“Lihat Paket”).
- Jangan menumpuk lebih dari dua pola dekoratif di area yang sama (mis. lingkaran + dot grid + grain + garis melengkung sekaligus).
- Kartu boleh bervariasi ukurannya, tetapi tepi dan baseline tetap sejajar dengan grid.

---

## 4. Trend Radar 2026–2027

Gunakan tabel ini saat AI mengeksplorasi tren. **Adopt** = dianjurkan; **Adapt** = boleh terbatas; **Avoid** = dilarang.

| Tren | Sikap | Cara memakai di POS Basic |
| --- | --- | --- |
| Editorial layout & tipografi display besar | **Adopt** | Hero dan section pembuka dengan headline 56–96px, komposisi asimetris, label kecil |
| Bento grid | **Adopt** | Modul keunggulan, statistik, highlights produk; maksimal satu hero module per grid |
| Warm minimalism & warna tanah | **Adopt** | Palet Gerabah, blok warna, ruang lega, garis tipis |
| Product-in-action storytelling | **Adopt** | Mockup kartu pesanan/status dapur/QR yang realistis |
| Micro-interaction & scroll reveal halus | **Adopt** | Hover, lift, arrow shift, reveal singkat; hormati reduced motion |
| Pill controls & sticky contextual CTA | **Adopt** | Filter blog, badge, tombol WhatsApp sticky/floating |
| Grain/noise & tekstur kertas | **Adapt** | Maksimal 3–4% opacity, CSS/SVG ringan, tidak mengganggu teks |
| Kinetic marquee / ticker | **Adapt** | Hanya untuk info non-esensial, pausable saat hover, tidak berkedip, wajib reduced-motion |
| Blur/glassmorphism | **Adapt** | Hanya header sticky (`bg-canvas/90 backdrop-blur`) atau overlay fungsional |
| 3D ringan & kartu miring | **Adapt** | Satu-dua kartu produk dengan perspective/perspective ringan; tanpa WebGL berat |
| Dark mode / tema gelap | **Avoid** | Di luar lingkup MVP; panel gelap `primary` sudah cukup untuk kontras |
| Purple/blue AI gradient, neon glow | **Avoid** | Bertentangan dengan identitas Gerabah |
| Glassmorphism di kartu & tombol | **Avoid** | Menurunkan keterbacaan dan terasa generik |
| Auto-carousel, scroll-jacking, parallax teks | **Avoid** | Mengganggu aksesibilitas dan performa |
| Animasi intro panjang / preloader | **Avoid** | Memperlambat akses ke konten dan CTA |
| Infinite animated background mesh | **Avoid** | Berat, mengganggu fokus, tidak perlu |
| Testimoni/logo klien/angka karangan | **Avoid** | Dilarang sampai data final tersedia |

### Gerbang evaluasi tren baru

Sebelum memakai tren yang belum tercantum, AI wajib menjawab **ya** untuk semua:

1. Apakah tren ini memperkuat pesan section, bukan sekadar dekorasi?
2. Apakah tetap terasa Gerabah + Geist, bukan template tren generik?
3. Apakah CTA WhatsApp dan keterbacaan tetap dominan?
4. Apakah lolos kontras, keyboard, reduced motion, dan target sentuh?
5. Apakah tetap ringan (tanpa library berat) dan tidak menambah CLS?

Jika ada satu jawaban “tidak”, jangan dipakai.

---

## 5. Arsitektur Halaman & Section Blueprint

### 5.1 Landing page `/`

Urutan naratif yang wajib dipertahankan:

1. **Header** — logo POS Basic, navigasi `Tentang`, `Keunggulan`, `Paket`, `Blog`, `FAQ`, tombol WhatsApp. Sticky, tinggi 72px mobile / 80px desktop, latar `canvas/90` + backdrop blur tipis. Mobile: tombol WA ikon 44px + menu; panel menu full-width di bawah header; Escape menutup; `aria-expanded` & `aria-controls` wajib.
2. **Hero** — label pill “POS untuk kantin kampus hingga kafe”, H1 “Kelola pesanan kantin & kafe, dari satu tempat.” (frasa aksen `primary`), deskripsi singkat, CTA primer **Konsultasi via WhatsApp**, CTA sekunder **Lihat Paket**, tiga highlight (`QR table ordering`, `Kasir terpusat`, `Multi-outlet`), dan visual kartu pesanan.
3. **Tentang (`#tentang`)** — narasi brand 2 paragraf, pill audiens (Kantin kampus / Kafe & kedai / Food court / multi-outlet), dan bento 3 kartu: kartu `primary` “Satu keranjang” + 2 kartu statistik (`100–300 ms`, `3 paket`).
4. **Keunggulan (`#keunggulan`)** — 6 kemampuan inti: QR Table Ordering, Satu Keranjang Banyak Outlet, Kasir Terpusat, Distribusi Realtime, Keamanan Data, Tiga Paket Desain. Boleh dikembangkan menjadi bento, tetapi keenam topik wajib ada.
5. **Paket (`#paket`)** — aturan detail di Bagian 6.1. **Design guide adalah pembeda utama paket** dan wajib terlihat jelas di setiap kartu.
6. **Alur (`#alur`)** — panel `primary` berisi 4 langkah bernomor: Scan QR di meja → Pilih menu & bayar → Kasir memproses → Outlet menyiapkan. Di desktop boleh berupa stepper/timeline/bento; di mobile bertumpuk berurutan.
7. **FAQ (`#faq`)** — 6 pertanyaan; accordion native `<details>`, item pertama terbuka; kolom kiri berisi label, judul, deskripsi, tombol outline “Tanya lewat WhatsApp”.
8. **Blog Preview** — latar `tint-soft`, heading, tautan “Semua artikel”, dan 3 kartu artikel terbaru (loading/error/empty state wajib ada). Sumber artikel dari Supabase atau seed lokal.
9. **CTA akhir** — panel `tint` radius 28px, judul “Siap menata pesanan kantin dan kafe Anda?”, deskripsi singkat, tombol primer WhatsApp, tombol sekunder “Lihat Paket”. Ornamen lingkaran/aksen boleh dipakai.
10. **Footer** — latar `primary`; logo + deskripsi; kolom Navigasi, Paket, Kontak; tautan Kebijakan Privasi; copyright + baris teknologi. Padding bawah mobile cukup agar tidak tertutup tombol WhatsApp mengambang.

Urutan section boleh dikreasikan ulang hanya jika seluruh blok informasi dan anchor tetap ada; **anchor `#tentang`, `#keunggulan`, `#paket`, `#alur`, `#faq` wajib dipertahankan**.

### 5.2 Blog `/blog`

1. **Hero editorial** — label “Blog & Panduan”, H1 “Catatan dan panduan untuk kantin kampus hingga kafe.”, deskripsi singkat, ornamen lingkaran/aksen yang halus.
2. **Toolbar** — judul “Jelajahi tulisan”, jumlah artikel (`aria-live="polite"`), input pencarian dengan ikon dan tombol clear, lalu pill filter: `Semua`, `Panduan`, `Operasional`, `Arsitektur`, `Pembayaran`, `Studi Kasus`.
3. **Sinkronisasi URL** — query `q` dan `kategori`; debounce pencarian 250ms.
4. **Filter aktif** — ringkasan “Filter aktif untuk ‘…’ di kategori …” + tombol “Reset filter”.
5. **Artikel unggulan** — hanya tampil saat tidak ada filter aktif; kartu besar terbelah (cover kiri, konten kanan), label “Artikel Unggulan”, judul, ringkasan, meta, tombol “Baca artikel”.
6. **Grid artikel lainnya** — 1 kolom mobile, 2 kolom `md`, 3 kolom `lg`, gap 24px. Kartu bisa di-hover terangkat 4px; judul berubah ke `primary`; panah bergeser.
7. **State wajib** — skeleton 6 kartu saat memuat; state error dengan tombol “Coba lagi”; empty state yang membedakan “belum ada artikel” dan “tidak ada yang cocok dengan filter”.
8. **CTA akhir** — komponen CTA landing dipakai ulang.

### 5.3 Artikel `/blog/:slug`

- **Breadcrumb**: Beranda → Blog → Kategori (target minimal 44px).
- **Header artikel**: badge kategori, H1, excerpt, avatar inisial penulis + nama, tanggal panjang Indonesia + durasi baca.
- **Cover artikel**: gaya poster `PostCover` varian `article` setinggi 260px mobile / 400px desktop; jika `coverUrl` tersedia, tampilkan foto dengan gradient gelap di bawah dan teks putih.
- **Isi artikel**: lebar maksimal 760px; dukung markdown-lite: `##`, `###`, paragraf, daftar, kutipan, `**bold**`, `*italic*`, `` `code` ``.
- **Inline CTA**: panel `tint` radius 22px berisi label “Dari POS Basic”, pertanyaan kontekstual, dan tombol WhatsApp yang menyertakan judul artikel di pesannya.
- **Kembali ke blog** + **Artikel terkait** maksimal 3 kartu (prioritaskan kategori sama).
- **State**: loading skeleton, error + retry, artikel tidak ditemukan. JSON-LD `Article` wajib diisi.

### 5.4 Halaman lain

- **`/kebijakan-privasi`** — hero legal ringkas, kartu putih maksimal 760px berisi paragraf dan subjudul; tanggal pembaruan; tautan WhatsApp di bagian kontak.
- **404** — kartu putih terpusat radius 28px, badge “404”, judul, penjelasan, tombol “Kembali ke Beranda” dan “Baca Blog”, ornamen lingkaran halus.

---

## 6. Kontrak Komponen

### 6.1 Kartu Paket (paling kritis)

- **Urutan wajib:** `Reguler` → `Enterprise` → `Premium`. Enterprise selalu di tengah (desktop) dan tetap di urutan kedua (mobile).
- **Highlight Enterprise:** kartu memakai latar `primary`, teks terang, badge pill `accent` dengan teks `accent-deep` (“Untuk Kebutuhan Khusus”), dan sedikit terangkat di desktop (`lg:-translate-y-4`). Jangan menggeser Enterprise ke kiri/kanan.
- **Isi wajib tiap kartu:** nama paket, tagline, deskripsi, kotak “Desain guide · seluruh program POS” berisi aturan desain paket, blok harga, daftar fitur dengan ikon centang, tombol WhatsApp.
- **Aturan paket yang tidak boleh diubah:**
  - Reguler = desain default produk.
  - Enterprise = desain bebas request/custom.
  - Premium = pilihan dari beberapa desain guide yang tersedia.
- **Harga wajib tampil:** prefix “Mulai dari”, nominal besar (mis. `Rp—` sebagai placeholder), periode `/bulan`. Jangan mengganti harga dengan “Hubungi kami” atau menyembunyikannya.
- **Kontras di kartu highlight:** tagline/ikon memakai `accent-soft` atau putih; label kecil di kotak transparan memakai putih; prefix/periode memakai `tint`; jangan memakai `accent` atau `canvas/70` untuk teks kecil.
- **Tombol:** kartu highlight memakai tombol `accent` (teks `accent-deep`); kartu lain memakai `primary`. Label saat ini: “Pilih Paket Reguler”, “Konsultasi Enterprise”, “Pilih Paket Premium”. Semua membuka WhatsApp dengan pesan otomatis sesuai paket.

### 6.2 Tombol & tautan

- Komponen dasar: `Button` (`src/components/ui/button.tsx`). Radius 10px, font 14–15px semibold, ikon 16px, transisi 200ms, aktif turun 1px.
- Ukuran: `sm` & default 44px, `lg` 48px, `icon` 44×44px. Area sentuh minimal 44px.
- Varian: `primary`, `accent`, `outline`, `secondary`, `ghost`, `white`, `outline-light`. Pilih satu CTA primer per area; CTA sekunder memakai `outline`.
- Fokus terlihat: ring 3px dengan offset 2px. Untuk latar terang gunakan `ring-primary` solid/opasitas tinggi; di atas `primary` gunakan `ring-accent-soft`.
- Tautan teks: `text-primary`, hover `primary-deep`, underline offset 4px untuk tautan dalam paragraf.

### 6.3 Kartu artikel & cover

- **Kartu standar (`PostCard`):** radius 18px, border `line`, latar putih, padding dalam 20px, cover tinggi 144px (radius 14px) di bagian atas, judul 19px semibold, excerpt maks. 3 baris, meta tanggal + menit baca, tautan “Baca →”. Hover: naik 4px, border `primary/30`, shadow card.
- **Kartu unggulan:** radius 24px, split 50/50 desktop, cover minimal 372px, padding 24px, tombol “Baca artikel”.
- **Cover poster (`PostCover`):** nomor indeks besar dekoratif (`aria-hidden`) + chip kategori + judul/blurb untuk varian artikel. Tema fallback per kategori:
  - `Panduan`, `Operasional`, `Pembayaran`: latar `primary`, angka `canvas/60`, chip `accent`/`accent-deep`.
  - `Arsitektur`: latar `accent`, angka `accent-deep/60`, chip putih/`primary`.
  - `Studi Kasus`: latar `tint`, angka `primary/75`, chip putih/`primary`.
- Nomor dekoratif tetap harus memenuhi kontras teks besar ≥3:1 — jangan menurunkan opasitasnya di bawah nilai yang sudah lolos.
- Jika `coverUrl` diisi, gambar menutupi area cover (`object-cover`), overlay gradient `ink/80 → transparan`, label dan judul putih.
- Semua kartu artikel harus dapat diakses lewat keyboard; hindari dua tautan yang membingungkan dalam satu kartu.

### 6.4 Form, pencarian, dan filter

- Input tinggi 48px, radius 10px, border `line`, latar putih, ikon pencarian di kiri, placeholder `text-muted`, fokus border `primary` + ring.
- Tombol filter pill tinggi 44px, aktif `bg-primary text-white border-primary`, tidak aktif `bg-white text-ink border-line`, hover `bg-tint-soft`.
- Filter memakai `aria-pressed`; hasil pencarian diumumkan lewat `aria-live="polite"`.

### 6.5 FAQ

- Gunakan elemen native `<details>`/`<summary>` (tanpa library accordion).
- Ringkasan minimal tinggi 44px, padding vertikal 20px, teks 17px semibold, hover `primary`.
- Ikon plus dalam lingkaran 32px border `line`, berputar 45° saat terbuka.
- Jawaban 15px, line-height 1.75, `text-muted`, lebar maksimal 2xl.

### 6.6 Header, footer, dan WhatsApp mengambang

- **Header** sticky; logo memakai `Logo` dengan mark 36px; navigasi desktop gap 32px; item aktif Blog berwarna `primary` dengan titik `accent` di kiri.
- **Footer** memakai latar `primary`; judul kolom 11px uppercase `accent-soft`; tautan `canvas/90`, hover putih; fokus ring `accent-soft`.
- **WhatsApp mengambang** (`WhatsAppFloat`): pill fixed kanan bawah, tinggi 48px, latar `primary`, ikon dalam lingkaran `accent`, label “Chat WhatsApp” di `sm+` dan “WhatsApp” di mobile. Jangan menutupi CTA atau konten penting; footer sudah menyediakan ruang bawah di mobile.
- Semua tautan eksternal WhatsApp: `target="_blank"`, `rel="noopener noreferrer"`.

---

## 7. Copy & Konten

### Suara brand

- Bahasa Indonesia yang jelas, tenang, praktis, dan spesifik. Sapa pengunjung dengan **“Anda”**, bukan “kamu”.
- Hindari hiperbola, tanda seru berlebihan, jargon teknis tanpa penjelasan, dan klaim tanpa bukti.
- Judul section memakai sentence case; label kecil uppercase; CTA memakai kata kerja.
- Setiap section menjelaskan **apa manfaatnya bagi pemilik kantin/kafe**, bukan spesifikasi teknis semata.

### Fakta & batasan konten

- Fokus pada layanan POS untuk **kantin kampus, kafe, kedai, food court, dan multi-outlet**.
- Jangan mengarang testimoni, logo klien, sertifikasi, jumlah pengguna, atau angka harga. Statistik yang ada (`100–300 ms`, `±180 milidetik`, `3 paket`) berasal dari materi produk dan tidak boleh ditambah tanpa data baru.
- **Placeholder yang belum final:** nomor WhatsApp `628000000000`, domain `https://posbasic.example.com`, harga `Rp—`, fitur final, testimoni, nama legal. Jangan menampilkan placeholder sebagai data final di copy final tanpa penanda yang jelas saat diminta.
- Kategori blog terkunci: `Panduan`, `Operasional`, `Arsitektur`, `Pembayaran`, `Studi Kasus`.

### Pesan WhatsApp

- Umum: “Halo POS Basic, saya ingin konsultasi tentang layanan POS untuk usaha saya.”
- Reguler: “Halo, saya tertarik dengan Paket Reguler POS Basic.”
- Premium: “Halo, saya tertarik dengan Paket Premium POS Basic.”
- Enterprise: “Halo, saya ingin konsultasi Paket Enterprise POS Basic.”
- Artikel: “Halo POS Basic, saya membaca artikel "{judul}" dan ingin konsultasi.”
- Nomor WhatsApp diatur lewat `VITE_WHATSAPP_NUMBER` dan `src/config/site.ts`.

---

## 8. Aksesibilitas, Responsif, dan Performa

### 8.1 Kontras warna (WCAG 2.1 AA)

Pasangan yang aman untuk teks normal:

| Kombinasi | Rasio |
| --- | --- |
| `ink` di atas `canvas` | 14,42:1 |
| `ink` di atas putih | 15,31:1 |
| `muted` di atas `canvas` | 5,82:1 |
| `muted` di atas putih | 6,18:1 |
| `muted` di atas `tint-soft` | 5,28:1 |
| `primary` di atas `canvas` | 6,09:1 |
| `primary` di atas putih | 6,46:1 |
| `primary` di atas `tint` | 5,06:1 |
| `white` di atas `primary` | 6,46:1 |
| `accent-soft` di atas `primary` | 4,76:1 |
| `tint` di atas `primary` | 5,06:1 |
| `canvas/90` di atas `primary` | 5,24:1 |
| `accent-deep` di atas `accent` | 9,57:1 |

**Hindari:**

- `accent` (#FFC184) di atas `primary` untuk teks kecil (4,07:1).
- `canvas/70` di atas `primary` (4,13:1) atau `primary/70` di atas `tint` (3,17:1).
- Teks abu-abu tipis di atas `tint-soft` atau di atas gambar tanpa overlay gelap.
- Nomor besar dekoratif dengan opasitas di bawah 3:1 (Lighthouse tetap menilainya sebagai teks).
- Teks di atas `coverUrl` dinamis tanpa gradient gelap yang cukup.

### 8.2 Aksesibilitas wajib

- Satu `<h1>` per halaman; heading hierarkis; landmark `<header>`, `<nav>`, `<main>`, `<footer>`.
- Skip link “Lewati ke konten utama” tersedia di layout.
- Semua interaksi dapat dijangkau keyboard; fokus terlihat minimal ring 3px dengan kontras jelas.
- Ikon dekoratif `aria-hidden="true"`; tombol ikon wajib punya `aria-label`.
- Gambar bermakna punya `alt`; gambar dekoratif `alt=""`.
- Gunakan `aria-current="page"`, `aria-pressed`, `aria-live`, `aria-expanded` sesuai konteks.
- Teks tidak boleh disampaikan hanya lewat warna (status selalu punya label).
- Hormati `prefers-reduced-motion`; tidak ada autoplay audio/video; animasi berulang harus bisa dihindari.
- Area sentuh ≥44px; target utama 48px.
- Tidak boleh ada horizontal overflow di lebar 320px maupun 390px.

### 8.3 Performa & implementasi

- Target Lighthouse mobile: **Performance, Accessibility, Best Practices, SEO ≥90**; target saat ini 94–100.
- Jangan menambah library animasi/visual berat tanpa alasan kuat; prioritaskan CSS/SVG.
- Gunakan font variable dari `@fontsource-variable/geist`; jangan memuat font eksternal tambahan.
- Animasi hanya `transform` dan `opacity`; hindari animasi `width`, `height`, `top`, `left`.
- Gambar: `loading="lazy"` (kecuali above the fold), dimensi/rasio jelas, `object-cover`, tanpa layout shift.
- Mockup UI dan ornamen dekoratif sebaiknya HTML/CSS/SVG agar tajam dan ringan.
- Jangan menambah CLS dari font atau gambar; pertahankan `font-display` default fontsource.
- PWA/manifest, meta SEO, canonical, OG, JSON-LD, sitemap, dan robots tetap dipertahankan.

---

## 9. Resep Eksekusi untuk AI

### Alur kerja wajib

1. Baca PRD + dokumen ini; tentukan tujuan halaman/section dan CTA utamanya.
2. Pilih **1 pola komposisi** dari Bagian 3 dan maksimal **1 elemen Trend Radar** yang relevan.
3. Gunakan token yang ada — jangan membuat palet atau font baru.
4. Susun konten sesuai blueprint halaman; pastikan semua state (loading, error, empty, hover, focus, reduced motion) terdefinisi.
5. Implementasikan dengan komponen yang sudah ada jika memungkinkan; tambah komponen baru di folder yang sesuai.
6. Periksa checklist di bawah sebelum menyatakan selesai.

### Hal yang WAJIB selalu benar

- Palet Gerabah + font Geist; latar utama `canvas`; teks utama `ink`.
- CTA utama WhatsApp dengan pesan sesuai konteks/paket.
- Urutan paket Reguler → Enterprise → Premium; Enterprise di tengah dan di-highlight; harga tampil.
- Design guide tetap menjadi pembeda utama paket.
- Bahasa Indonesia, sapaan “Anda”, tanpa data/testimoni karangan.
- Kontras AA, fokus keyboard terlihat, target sentuh ≥44px, `prefers-reduced-motion`.
- Responsif 320–1440px tanpa horizontal overflow.
- Tidak ada admin panel/auth/leads di situs ini.

### Hal yang DILARANG

- Mengganti font, palet, atau identitas Gerabah tanpa persetujuan.
- Mengubah paket menjadi 2/4 kartu, memindahkan Enterprise dari tengah, atau menghapus harga.
- Mengganti CTA utama menjadi form/email/telepon.
- Menambah testimoni, logo klien, badge sertifikasi, atau angka statistik karangan.
- Memakai gradient ungu/biru, glassmorphism berlebihan, neon, auto-carousel, scroll-jacking, atau preloader.
- Menghapus focus outline tanpa pengganti yang jelas.
- Menambah halaman admin, login, atau fitur di luar PRD.

### Checklist sebelum selesai

- [ ] Identitas Gerabah + Geist terasa konsisten; tidak ada warna/font di luar token.
- [ ] Ada satu `<h1>`; hierarki heading benar; label, anchor, dan navigasi berfungsi.
- [ ] CTA WhatsApp primer terlihat dan pesan otomatisnya benar (umum/paket/artikel).
- [ ] Paket tampil Reguler–Enterprise–Premium; Enterprise di tengah, highlight, badge, harga tampil.
- [ ] Copy bahasa Indonesia jelas, tanpa klaim/testimoni/angka karangan.
- [ ] Kontras teks lolos AA; placeholder dan teks di atas warna dicek ulang.
- [ ] Semua state (loading, error, empty, hover, focus) ada dan rapi.
- [ ] Mobile 390px & desktop 1440px diperiksa; tidak ada overflow atau teks terpotong.
- [ ] `prefers-reduced-motion` tidak memunculkan animasi bermasalah.
- [ ] `npm run typecheck`, `npm run lint`, dan `npm run build` lolos.
- [ ] Lighthouse mobile keempat kategori ≥90 (jika tooling tersedia).

### Contoh prompt untuk AI

```text
Buat/ubah [halaman atau section] untuk website POS Basic.
Wajib ikuti docs/PRD-blog-landing-page.md dan docs/design.md.
Fondasi: palet Gerabah + Geist Variable. Arah komposisi: modern-editorial ekspresif
(maksimal 2 pola dari Bagian 3 dan 1 tren Adapt dari Bagian 4).
CTA utama WhatsApp; urutan paket Reguler–Enterprise–Premium dengan Enterprise
di tengah dan di-highlight; harga wajib tampil; design guide adalah pembeda utama.
Gunakan komponen yang sudah ada bila cocok, lengkapi state, jaga WCAG AA,
responsif 320–1440px, dan jalankan typecheck/lint/build.
```

---

## 10. Peta Implementasi

| Kebutuhan | Lokasi utama |
| --- | --- |
| Token warna, font, shadow, animasi, `bg-dots` | `src/index.css` |
| Identitas situs, URL, nomor & pesan WhatsApp | `src/config/site.ts` |
| Data paket, fitur, harga, urutan kartu | `src/features/landing/data/packages.ts` |
| Keunggulan, alur, FAQ | `src/features/landing/data/content.ts` |
| Section landing | `src/features/landing/components/` |
| Halaman & routing | `src/pages/`, `src/App.tsx` |
| Header, footer, container, logo, WhatsApp float | `src/components/layout/` |
| Komponen UI dasar (button, badge, input, section label, card) | `src/components/ui/` |
| Kartu artikel, cover, konten artikel | `src/features/blog/components/` |
| Tema cover, filter, format tanggal, artikel terkait | `src/features/blog/lib/format.ts` |
| Konten artikel seed | `src/features/blog/data/seed-posts.ts` |
| Skema & seed Supabase | `supabase/migrations/`, `supabase/seed.sql` |
| SEO, meta, JSON-LD | `src/components/seo/seo.tsx` |
| Sumber desain FigCraft & preview | `design/pos-basic-blog.figcraft`, `design/preview/` |
| PRD & panduan desain | `docs/PRD-blog-landing-page.md`, `docs/design.md` |

**Catatan pemeliharaan:** dokumen ini adalah panduan hidup. Tinjau kembali arah tren setiap 6 bulan dan perbarui bagian Trend Radar bila ada tren baru yang lolos gerbang evaluasi. Perubahan token atau aturan wajib harus diselaraskan dengan implementasi kode dan file FigCraft.
