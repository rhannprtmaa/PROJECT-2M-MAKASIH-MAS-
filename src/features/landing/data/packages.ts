export interface PackagePlan {
  id: 'reguler' | 'enterprise' | 'premium'
  name: string
  tagline: string
  description: string
  designGuide: string
  pricePrefix: string
  /** Placeholder — ganti dengan nominal final, contoh: 'Rp299.000'. */
  price: string
  period: string
  features: string[]
  highlight: boolean
  badge?: string
  ctaLabel: string
}

/**
 * Urutan tampilan di landing: Reguler — Enterprise (tengah, ditonjolkan) — Premium.
 * Nominal harga dan rincian fitur masih draf; ubah di file ini tanpa menyentuh UI.
 */
export const packages: PackagePlan[] = [
  {
    id: 'reguler',
    name: 'Reguler',
    tagline: 'Standar yang siap dipakai',
    description:
      'Untuk kantin kampus atau kafe yang ingin mulai rapi dengan desain bawaan POS Basic.',
    designGuide: 'Desain default produk untuk seluruh program POS',
    pricePrefix: 'Mulai dari',
    price: 'Rp—',
    period: '/bulan',
    features: [
      'Desain default POS Basic di semua layar',
      'Fitur inti kasir & QR table ordering',
      'Cocok untuk 1 kantin atau kafe',
      'Laporan penjualan dasar',
      'Dukungan via WhatsApp',
    ],
    highlight: false,
    ctaLabel: 'Pilih Paket Reguler',
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    tagline: 'Sepenuhnya sesuai brand',
    description:
      'Untuk pengelola multi-outlet atau kebutuhan khusus dengan desain yang bebas di-request.',
    designGuide: 'Desain bebas request (custom) untuk seluruh program POS',
    pricePrefix: 'Mulai dari',
    price: 'Rp—',
    period: '/bulan',
    features: [
      'Desain custom sesuai permintaan brand',
      'Semua fitur inti + seluruh modul pilihan',
      'Multi-outlet dengan kasir terpusat',
      'Distribusi pesanan realtime ke tiap outlet',
      'Pendampingan implementasi',
    ],
    highlight: true,
    badge: 'Untuk Kebutuhan Khusus',
    ctaLabel: 'Konsultasi Enterprise',
  },
  {
    id: 'premium',
    name: 'Premium',
    tagline: 'Karakter brand pilihanmu',
    description:
      'Untuk kafe dan kantin yang ingin tampil beda dengan pilihan desain guide yang tersedia.',
    designGuide: 'Pilihan beberapa desain guide siap pakai untuk seluruh program POS',
    pricePrefix: 'Mulai dari',
    price: 'Rp—',
    period: '/bulan',
    features: [
      'Pilih dari beberapa desain guide yang tersedia',
      'Fitur inti + pilihan modul tambahan',
      'Untuk 1–3 outlet',
      'Laporan lebih lengkap',
      'Dukungan prioritas via WhatsApp',
    ],
    highlight: false,
    ctaLabel: 'Pilih Paket Premium',
  },
]
