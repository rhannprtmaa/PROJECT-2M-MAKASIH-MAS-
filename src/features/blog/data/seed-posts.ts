import type { BlogPost } from '@/types/blog'

/**
 * Konten contoh lokal. Dipakai selama Supabase belum dikonfigurasi lewat .env.
 * Setiap artikel juga tersedia sebagai seed SQL di supabase/seed.sql.
 */
export const seedPosts: BlogPost[] = [
  {
    id: 'seed-1',
    slug: 'qr-table-ordering-tanpa-aplikasi',
    title: 'QR Table Ordering Tanpa Aplikasi: Pesan Langsung dari Meja',
    excerpt:
      'Pelanggan cukup memindai QR di meja untuk membuka menu. Tanpa login, tanpa unduh aplikasi, dengan kode acak agar pesanan iseng tidak terjadi.',
    category: 'Panduan',
    author: 'Tim Produk',
    readingMinutes: 6,
    featured: true,
    coverUrl: null,
    publishedAt: '2026-12-28T09:00:00+07:00',
    content: `Satu kode QR di setiap meja mengarah ke URL unik. Pelanggan membuka kamera, memindai, dan langsung melihat menu — tanpa daftar akun dan tanpa aplikasi yang perlu diunduh.

## Mengapa QR di meja
Kode acak dipakai agar URL meja tidak mudah ditebak. Artinya, orang yang tahu pola alamat tidak bisa dengan gampang membuat pesanan palsu untuk meja lain. Nama usaha dan nomor meja selalu terlihat sejak layar pertama, sehingga pelanggan yakin sedang memesan di tempat yang benar.

## Yang dilihat pelanggan
- Nama usaha dan nomor meja selalu terlihat sejak layar pertama.
- Menu dikelompokkan per outlet, dengan harga dan ketersediaan yang jelas.
- Satu keranjang menampung pilihan dari beberapa outlet sekaligus.
- Tombol keranjang menampilkan jumlah item dan total dalam satu tampilan.

## Catatan untuk gerai
Setiap item punya kolom catatan, misalnya “Sambal dipisah, ya.” atau “Sedikit es.” Catatan ini ikut terbawa sampai ke tiket outlet, sehingga dapur tidak perlu menebak.

> “Prinsipnya sederhana: pelanggan fokus memilih menu, bukan membuat akun.”

## Ringan di semua perangkat
Karena berjalan sebagai aplikasi web progresif (PWA), halaman menu tetap ringan di ponsel kelas menengah. Data menu di-cache di sisi klien sehingga perpindahan antarhalaman terasa instan. Saat koneksi buruk, halaman terakhir yang tersimpan tetap bisa dibuka dan pengguna mendapat petunjuk untuk mencoba lagi ketika jaringan pulih.

## Langkah berikutnya
Mulai dari satu gerai lebih dulu. Pastikan penamaan menu, harga, dan nomor meja sudah rapi sebelum menambah outlet. Setelah alurnya terbiasa, barulah perluas ke keranjang lintas outlet dan integrasi pembayaran.`,
  },
  {
    id: 'seed-2',
    slug: 'satu-keranjang-banyak-outlet',
    title: 'Satu Keranjang, Banyak Outlet',
    excerpt:
      'Pesanan utama dipecah menjadi sub-pesanan per outlet setelah lunas, lalu tiba di tiap dapur.',
    category: 'Operasional',
    author: 'Tim Operasional',
    readingMinutes: 5,
    featured: false,
    coverUrl: null,
    publishedAt: '2026-12-22T09:00:00+07:00',
    content: `Bayangkan satu meja di food court kampus. Tiga orang duduk bersama: satu memesan kopi dari kedai minuman, satu memilih nasi ayam dari gerai sebelah, dan satu lagi mengambil camilan dari outlet ketiga. Mereka ingin membayar sekali.

## Masalah: satu meja, banyak dapur
Kalau setiap outlet punya aplikasi sendiri, pelanggan harus membuat tiga pesanan dan tiga pembayaran. Kasir direpotkan, dapur tidak tahu urutan pesanan, dan pelanggan harus menunggu berkali-kali.

## Keranjang tetap satu
Dalam rancangan POS Basic, pelanggan memilih menu dari beberapa outlet ke dalam satu keranjang. Keranjang menampilkan asal outlet di setiap item agar tidak tertukar. Total yang dibayar adalah gabungan semuanya, namun data outletnya tetap tersimpan rapi.

## Setelah pembayaran lunas
Pesanan utama (main order) berstatus lunas, lalu sistem memecahnya menjadi sub-pesanan (sub order) per outlet. Setiap sub-pesanan dikirim ke layar outlet yang bersangkutan secara realtime. Kasir tetap melihat semuanya dalam satu daftar, sementara dapur hanya melihat bagiannya sendiri.

> “Pelanggan melihat satu pesanan. Dapur melihat pekerjaannya masing-masing.”

## Yang perlu dipikirkan
- Pastikan setiap item terhubung ke outlet asal sejak awal.
- Gunakan status pesanan yang konsisten: menunggu pembayaran, lunas, sedang disiapkan, dan selesai.
- Siapkan jalur eskalasi jika salah satu outlet sedang tutup atau kehabisan bahan.
- Uji alur pembatalan: sub-pesanan yang belum diproses harus bisa dibatalkan tanpa mengacaukan pesanan lain.

Dengan pemisahan ini, operasional multi-outlet terasa seperti satu pengalaman bagi pelanggan, tetapi tetap terkelola per dapur di belakang layar.`,
  },
  {
    id: 'seed-3',
    slug: 'row-level-security-di-balik-data-pos',
    title: 'Row Level Security di Balik Data POS',
    excerpt:
      'Staf outlet hanya melihat data outletnya, kasir mengelola pembayaran, dan pelanggan membaca menu tanpa bisa mengubah apa pun.',
    category: 'Arsitektur',
    author: 'Tim Teknologi',
    readingMinutes: 7,
    featured: false,
    coverUrl: null,
    publishedAt: '2026-12-18T09:00:00+07:00',
    content: `Data transaksi POS sangat sensitif. Dalam satu database, ada data beberapa outlet, beberapa peran pengguna, dan pelanggan yang tidak punya akun sama sekali. Row Level Security (RLS) di PostgreSQL membantu menjaga batas akses langsung di lapisan data.

## Kenapa RLS penting
Menyembunyikan tombol di tampilan saja tidak cukup. Kalau kunci API bocor atau seseorang memanggil endpoint langsung, database tetap harus menolak akses yang tidak berhak. RLS memastikan aturan itu berlaku untuk setiap baris data, bukan hanya di layar.

## Peran dan batas akses
- **Pelanggan:** hanya membaca menu dan status pesanannya sendiri lewat alur yang ditentukan; tidak bisa mengubah transaksi.
- **Staf outlet:** hanya melihat pesanan dan item untuk outletnya, ditentukan dari klaim identitas yang tervalidasi.
- **Kasir:** melihat seluruh pesanan, memverifikasi pembayaran, dan memperbarui status yang diizinkan.
- **Admin:** mengelola menu, pengguna, dan konfigurasi outlet.

## Contoh aturan
Tabel pesanan memiliki kolom outlet pada sub-pesanan. Kebijakan SELECT dapat memeriksa apakah outlet pengguna saat ini sama dengan outlet pada baris tersebut. Untuk tabel menu, pelanggan hanya boleh membaca item yang tersedia, sedangkan staf hanya boleh mengubah menu di outletnya.

## Uji sebelum produksi
RLS sebaiknya diuji dengan beberapa skenario: pengguna tanpa login, staf outlet A yang mencoba membaca data outlet B, kasir yang mencoba mengubah pengaturan admin, dan permintaan langsung ke API di luar aplikasi. Uji negatif ini sama pentingnya dengan uji fitur.

> “Aturan keamanan yang baik tetap bekerja walaupun tampilan aplikasi salah.”

Teknologi boleh sederhana, tetapi batas akses harus jelas. Dengan RLS, setiap peran cukup diberi akses minimum yang memang dibutuhkannya.`,
  },
  {
    id: 'seed-4',
    slug: 'dari-kasir-ke-dapur-100-300-milidetik',
    title: 'Dari Kasir ke Dapur dalam 100–300 Milidetik',
    excerpt:
      'Supabase Realtime mengirim notifikasi pesanan lunas lewat WebSocket ke layar tiap outlet.',
    category: 'Arsitektur',
    author: 'Tim Teknologi',
    readingMinutes: 5,
    featured: false,
    coverUrl: null,
    publishedAt: '2026-12-14T09:00:00+07:00',
    content: `Ketika kasir menandai pesanan lunas, dapur harus segera tahu. Menunggu pengguna me-refresh halaman terlalu lambat dan berisiko membuat pesanan terlewat. Di POS Basic, perubahan status dikirim lewat Supabase Realtime.

## Cara kerjanya
Supabase Realtime membuka koneksi WebSocket dari perangkat yang terhubung. Layar tiap outlet berlangganan perubahan pada channel pesanan yang relevan. Saat kasir memperbarui status pesanan menjadi lunas, database mengirim perubahan itu ke klien yang berlangganan — tanpa perlu polling terus-menerus.

## Kenapa hanya setelah lunas
Sub-pesanan baru dipecah dan dikirim ke outlet setelah pembayaran terverifikasi. Dengan begitu, dapur tidak memasak pesanan yang belum dibayar, dan pelanggan tidak menerima tagihan ganda. Status pesanan menjadi sumber kebenaran tunggal.

## Yang menjaga pengalaman tetap mulus
- **Koneksi dipantau:** jika WebSocket terputus, layar menampilkan penanda dan mencoba tersambung ulang.
- **Sinkronisasi ulang:** saat koneksi pulih, data terbaru diambil ulang lewat query biasa agar tidak ada perubahan yang terlewat.
- **Channel dibatasi:** perangkat outlet hanya berlangganan perubahan yang relevan dengan outletnya.
- **Batas pemakaian wajar:** realtime hanya dipakai untuk alur operasional, bukan untuk semua halaman.

> “Realtime bukan pengganti data yang benar; ia hanya membuat perubahan terasa instan.”

Dengan pendekatan ini, pesanan dari kasir bisa tampil di layar outlet dalam hitungan ratusan milidetik, sementara keandalan tetap terjaga meski jaringan sempat bermasalah.`,
  },
  {
    id: 'seed-5',
    slug: 'qris-dinamis-dan-payment-gateway',
    title: 'QRIS Dinamis dan Payment Gateway',
    excerpt:
      'Mulai dari pembayaran manual di kasir, lalu tambahkan QRIS dinamis saat operasional sudah siap.',
    category: 'Pembayaran',
    author: 'Tim Produk',
    readingMinutes: 6,
    featured: false,
    coverUrl: null,
    publishedAt: '2026-12-10T09:00:00+07:00',
    content: `Tidak semua gerai butuh pembayaran otomatis sejak hari pertama. Banyak kantin dan kafe lebih nyaman mulai dari pembayaran tunai atau transfer di kasir. POS Basic dirancang agar pembayaran bisa ditingkatkan bertahap.

## Tahap 1: pembayaran manual
Pelanggan memesan lewat QR, lalu menunjukkan nomor pesanan ke kasir. Kasir menerima tunai, kartu, atau transfer, lalu menandai pesanan lunas. Setelah itu, sub-pesanan dikirim ke outlet. Alur ini paling sederhana dan mudah dilatih ke staf.

## Tahap 2: QRIS dinamis
Ketika volume transaksi mulai naik, kasir bisa membuat QRIS dengan nominal yang sudah terisi sesuai total pesanan. Pelanggan memindai, membayar, dan sistem menerima notifikasi pembayaran dari penyedia pembayaran. Status pesanan berubah otomatis tanpa kasir mengetik ulang nominal.

## Memilih payment gateway
Beberapa penyedia populer di Indonesia antara lain Midtrans, Xendit, dan Tripay. Pertimbangkan biaya per transaksi, kecepatan settlement, kelengkapan dokumentasi webhook, dan kualitas dukungan. Tidak ada kewajiban memakai semuanya — pilih satu yang paling cocok.

## Webhook yang aman
- Verifikasi tanda tangan atau signature dari penyedia sebelum mengubah status pesanan.
- Gunakan id pesanan internal agar notifikasi berulang tidak membuat pesanan diproses dua kali (idempotensi).
- Simpan log notifikasi untuk rekonsiliasi jika ada selisih.
- Jangan pernah menaruh kunci rahasia di aplikasi client; simpan di server atau Edge Function.

> “Pembayaran yang baik adalah pembayaran yang bisa dicocokkan.”

Mulailah dari yang paling nyaman bagi gerai Anda, lalu tambahkan otomasi saat operasional dan volume transaksi sudah mendukung.`,
  },
  {
    id: 'seed-6',
    slug: 'dari-satu-kantin-kampus-ke-tiga-outlet',
    title: 'Dari Satu Kantin Kampus ke Tiga Outlet',
    excerpt:
      'Ilustrasi bagaimana alur satu keranjang dan desain guide membantu operasional berkembang tanpa mulai dari nol lagi.',
    category: 'Studi Kasus',
    author: 'Tim Operasional',
    readingMinutes: 6,
    featured: false,
    coverUrl: null,
    publishedAt: '2026-12-05T09:00:00+07:00',
    content: `*Catatan: cerita ini adalah ilustrasi berdasarkan pola implementasi yang kami rancang, bukan studi kasus pelanggan tertentu.*

Sebuah kantin kampus dengan satu gerai harus melayani puluhan mahasiswa dalam jeda istirahat yang singkat. Pesanan dicatat di kertas, sering tertukar, dan rekap harian harus dihitung ulang setiap malam.

## Titik balik
Pengelola memindahkan pemesanan ke alur QR table ordering dengan Paket Reguler. Menu dan harga dirapikan per kategori, meja diberi kode QR, dan kasir mulai menandai pesanan lunas di layar yang sama. Dalam beberapa minggu, staf terbiasa melihat daftar pesanan masuk tanpa perlu mengumpulkan kertas.

## Menambah outlet
Ketika dua gerai lain bergabung di area yang sama, tantangan berubah: pelanggan ingin memesan dari beberapa gerai dan membayar sekali. Alur satu keranjang banyak outlet mulai dipakai. Setiap item membawa identitas gerai asalnya, sehingga sub-pesanan bisa dikirim ke layar masing-masing setelah pembayaran lunas.

## Desain yang mengikuti brand
Pengelola kemudian memilih Paket Premium untuk menggunakan salah satu desain guide yang tersedia. Warna dan tipografi halaman menu diselaraskan dengan identitas kantin, sementara alur kerjanya tetap sama. Staf tidak perlu mempelajari aplikasi baru karena struktur layarnya tidak berubah.

## Pelajaran yang bisa diambil
- **Mulai dari satu gerai.** Rapikan menu, harga, dan alur pembayaran sebelum menambah outlet.
- **Pilih paket sesuai tahap.** Reguler cukup untuk memulai; Premium dan Enterprise menyusul saat kebutuhan desain dan skala bertambah.
- **Latih staf lebih awal.** Perubahan kebiasaan biasanya lebih menantang daripada teknologinya.
- **Ukur hal sederhana.** Waktu tunggu, pesanan salah, dan rekap harian adalah indikator awal yang mudah dipantau.

> “Sistem yang baik tidak terasa rumit bagi pelanggan, tetapi membuat pekerjaan tim jauh lebih teratur.”

Pertumbuhan operasional tidak harus dimulai dari sistem yang rumit. Mulailah dari alur yang benar, lalu biarkan sistem dan desainnya tumbuh mengikuti kebutuhan.`,
  },
]
