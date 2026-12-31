import type { LucideIcon } from 'lucide-react'
import {
  Layers,
  MonitorSmartphone,
  Palette,
  QrCode,
  ShieldCheck,
  Zap,
} from 'lucide-react'

export interface ProductFeature {
  title: string
  description: string
  icon: LucideIcon
}

export const productFeatures: ProductFeature[] = [
  {
    title: 'QR Table Ordering',
    description:
      'Pelanggan memindai QR di meja dan memilih menu langsung dari browser, tanpa unduh aplikasi.',
    icon: QrCode,
  },
  {
    title: 'Satu Keranjang, Banyak Outlet',
    description:
      'Pesanan dari beberapa outlet masuk dalam satu keranjang, lalu dipecah menjadi sub-pesanan per outlet.',
    icon: Layers,
  },
  {
    title: 'Kasir Terpusat',
    description:
      'Satu layar kasir untuk memantau pesanan masuk, memverifikasi pembayaran, dan mengelola alur pesanan.',
    icon: MonitorSmartphone,
  },
  {
    title: 'Distribusi Realtime',
    description:
      'Setelah lunas, pesanan diteruskan ke layar outlet terkait dalam 100–300 milidetik.',
    icon: Zap,
  },
  {
    title: 'Keamanan Data',
    description:
      'Row Level Security memastikan setiap staf hanya mengakses data outletnya sendiri.',
    icon: ShieldCheck,
  },
  {
    title: 'Tiga Paket Desain',
    description:
      'Mulai dari desain default, pilih desain guide yang tersedia, hingga custom sesuai brand Anda.',
    icon: Palette,
  },
]

export interface FlowStep {
  title: string
  description: string
}

export const flowSteps: FlowStep[] = [
  {
    title: 'Scan QR di meja',
    description:
      'Pelanggan memindai QR di meja. Menu langsung terbuka di browser tanpa login dan tanpa aplikasi.',
  },
  {
    title: 'Pilih menu & bayar',
    description:
      'Pilihan dari beberapa outlet masuk satu keranjang. Pembayaran dilakukan di kasir atau lewat QRIS.',
  },
  {
    title: 'Kasir memproses',
    description:
      'Kasir memverifikasi pembayaran. Setelah lunas, pesanan utama dipecah menjadi sub-pesanan.',
  },
  {
    title: 'Outlet menyiapkan',
    description:
      'Sub-pesanan tiba di layar outlet terkait secara realtime, siap disiapkan dapur atau barista.',
  },
]

export interface FaqItem {
  question: string
  answer: string
}

export const faqs: FaqItem[] = [
  {
    question: 'Apa itu POS Basic?',
    answer:
      'POS Basic adalah layanan point of sale untuk kantin kampus hingga kafe. Sistemnya mencakup QR table ordering, kasir terpusat, dan distribusi pesanan realtime ke tiap outlet.',
  },
  {
    question: 'Apakah pelanggan perlu mengunduh aplikasi?',
    answer:
      'Tidak. Pelanggan cukup memindai QR di meja dan membuka menu lewat browser. Kasir dan staf outlet menggunakan layar POS yang terhubung ke data yang sama.',
  },
  {
    question: 'Apa perbedaan paket Reguler, Premium, dan Enterprise?',
    answer:
      'Reguler memakai desain default produk. Premium memberi pilihan beberapa desain guide yang sudah tersedia. Enterprise bebas request desain untuk seluruh program POS. Fitur inti sama, dengan pilihan modul yang bisa menyesuaikan paket.',
  },
  {
    question: 'Apakah bisa dipakai untuk lebih dari satu outlet?',
    answer:
      'Bisa. Satu keranjang dapat memuat pesanan dari beberapa outlet, lalu pesanan dipecah otomatis setelah pembayaran lunas. Paket Enterprise dirancang untuk kebutuhan multi-outlet dengan kasir terpusat.',
  },
  {
    question: 'Bagaimana cara berlangganan?',
    answer:
      'Klik salah satu tombol WhatsApp di halaman ini. Tim akan membantu memetakan kebutuhan, merekomendasikan paket, lalu menjelaskan langkah berikutnya sebelum Anda memutuskan.',
  },
  {
    question: 'Apakah harga paket sudah termasuk desain?',
    answer:
      'Setiap paket sudah mencakup desain guide sesuai ketentuannya: default untuk Reguler, pilihan desain untuk Premium, dan custom sesuai request untuk Enterprise. Detail lingkup dan harga final dikonfirmasi saat konsultasi.',
  },
]
