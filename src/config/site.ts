/**
 * Identitas dan konfigurasi situs.
 * Nilai yang masih placeholder (nomor WhatsApp, domain) bisa diganti lewat .env
 * atau langsung di file ini sebelum rilis.
 */
const whatsappNumber = (
  import.meta.env.VITE_WHATSAPP_NUMBER ?? '628000000000'
).replace(/\D/g, '')

export const siteConfig = {
  name: 'POS Basic',
  legalName: 'POS Basic',
  title: 'POS Basic — POS untuk Kantin Kampus hingga Kafe',
  tagline: 'POS untuk kantin kampus hingga kafe',
  description:
    'POS Basic membantu kantin kampus, kafe, dan multi-outlet mencatat pesanan, menerima pembayaran, dan mengirim pesanan ke dapur secara realtime.',
  url: (import.meta.env.VITE_SITE_URL ?? 'https://posbasic.example.com').replace(
    /\/$/,
    '',
  ),
  whatsappNumber,
  whatsappMessage:
    'Halo POS Basic, saya ingin konsultasi tentang layanan POS untuk usaha saya.',
  locale: 'id_ID',
} as const

export function packageWhatsAppLink(packageName: string) {
  const message =
    packageName === 'Enterprise'
      ? 'Halo, saya ingin konsultasi Paket Enterprise POS Basic.'
      : `Halo, saya tertarik dengan Paket ${packageName} POS Basic.`
  return buildWhatsAppLink(message)
}

export function buildWhatsAppLink(message: string = siteConfig.whatsappMessage) {
  const number = siteConfig.whatsappNumber
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`
}
