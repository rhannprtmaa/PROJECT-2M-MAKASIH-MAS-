import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { buildWhatsAppLink, siteConfig } from '@/config/site'
import { WhatsAppIcon } from '@/components/ui/icons'
import { Container } from './container'
import { Logo } from './logo'

const footerNav = [
  { label: 'Tentang', to: '/#tentang' },
  { label: 'Keunggulan', to: '/#keunggulan' },
  { label: 'Paket', to: '/#paket' },
  { label: 'FAQ', to: '/#faq' },
  { label: 'Blog', to: '/blog' },
] as const

const footerPackages = ['Reguler', 'Enterprise', 'Premium'] as const
const copyrightYear = new Date().getFullYear()

export function Footer() {
  const whatsappLink = buildWhatsAppLink()

  return (
    <footer className="relative overflow-hidden bg-primary text-canvas">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-white/[0.06]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-accent/10"
      />

      <Container className="relative pb-24 pt-16 md:pb-12 lg:pt-20">
        <div className="grid gap-12 md:grid-cols-2 lg:grid-cols-[1.5fr_0.8fr_0.8fr_1fr] lg:gap-10">
          <div className="max-w-sm">
            <Link
              to="/"
              aria-label="POS Basic — Beranda"
              className="inline-flex rounded-[10px] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-soft focus-visible:ring-offset-2 focus-visible:ring-offset-primary"
            >
              <Logo tone="light" />
            </Link>
            <p className="mt-5 text-sm leading-6 text-[#F6D8C7]">
              {siteConfig.description}
            </p>
            <p className="mt-4 text-[13px] font-medium text-accent-soft">
              Kantin kampus, kafe, hingga multi-outlet.
            </p>
          </div>

          <div>
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent-soft">
              Navigasi
            </h2>
            <ul className="mt-4 space-y-1">
              {footerNav.map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className="inline-flex min-h-11 items-center text-sm font-medium text-canvas/90 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-soft focus-visible:ring-offset-2 focus-visible:ring-offset-primary rounded"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent-soft">
              Paket
            </h2>
            <ul className="mt-4 space-y-1">
              {footerPackages.map((name) => (
                <li key={name}>
                  <Link
                    to="/#paket"
                    className="inline-flex min-h-11 items-center text-sm font-medium text-canvas/90 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-soft focus-visible:ring-offset-2 focus-visible:ring-offset-primary rounded"
                  >
                    Paket {name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent-soft">
              Kontak
            </h2>
            <p className="mt-4 text-sm leading-6 text-[#F6D8C7]">
              Punya pertanyaan tentang paket atau implementasi? Tim kami siap
              membantu lewat WhatsApp.
            </p>
            <a
              href={whatsappLink}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-[10px] text-sm font-semibold text-canvas underline decoration-accent/70 underline-offset-4 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-soft focus-visible:ring-offset-2 focus-visible:ring-offset-primary"
            >
              <WhatsAppIcon className="size-4" />
              Konsultasi via WhatsApp
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </a>
            <div className="mt-2">
              <Link
                to="/kebijakan-privasi"
                className="inline-flex min-h-11 items-center text-sm font-medium text-canvas/90 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-soft focus-visible:ring-offset-2 focus-visible:ring-offset-primary rounded"
              >
                Kebijakan Privasi
              </Link>
            </div>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-3 border-t border-white/15 pt-6 text-xs text-[#F6D8C7] md:flex-row md:items-center md:justify-between">
          <p>
            © {copyrightYear} {siteConfig.legalName}. Blog &amp; profil layanan POS.
          </p>
          <p>Dibangun dengan React, Vite, Tailwind CSS &amp; Supabase.</p>
        </div>
      </Container>
    </footer>
  )
}
