import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowUpRight, Menu, X } from 'lucide-react'
import { buildWhatsAppLink } from '@/config/site'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { WhatsAppIcon } from '@/components/ui/icons'
import { Container } from './container'
import { Logo } from './logo'

const navItems = [
  { label: 'Tentang', to: '/#tentang' },
  { label: 'Keunggulan', to: '/#keunggulan' },
  { label: 'Paket', to: '/#paket' },
  { label: 'Blog', to: '/blog' },
  { label: 'FAQ', to: '/#faq' },
] as const

export function Header() {
  const location = useLocation()
  const routeKey = `${location.pathname}${location.hash}`
  const [openOnRoute, setOpenOnRoute] = useState<string | null>(null)
  const open = openOnRoute === routeKey
  const closeMenu = () => setOpenOnRoute(null)
  const whatsappLink = buildWhatsAppLink()
  const isBlog = location.pathname.startsWith('/blog')

  useEffect(() => {
    if (!open) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeMenu()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [open])

  return (
    <header className="sticky top-0 z-50 border-b border-line-soft bg-canvas/90 backdrop-blur-md">
      <Container className="relative flex h-[72px] items-center justify-between gap-4 lg:h-20">
        <Link
          to="/"
          aria-label="POS Basic — Beranda"
          className="rounded-[10px] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
          onClick={closeMenu}
        >
          <Logo />
        </Link>

        <nav aria-label="Navigasi utama" className="hidden items-center gap-8 lg:flex">
          {navItems.map((item) => {
            const active = item.to === '/blog' && isBlog
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative inline-flex min-h-11 items-center text-[15px] transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
                  active
                    ? 'font-semibold text-primary'
                    : 'font-medium text-muted hover:text-primary',
                )}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute -left-3 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-accent"
                  />
                )}
              </Link>
            )
          })}
        </nav>

        <div className="flex items-center gap-2">
          <Button asChild size="sm" className="hidden lg:inline-flex">
            <a href={whatsappLink} target="_blank" rel="noopener noreferrer">
              <WhatsAppIcon className="size-4" />
              Chat WhatsApp
            </a>
          </Button>

          <a
            href={whatsappLink}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Chat via WhatsApp"
            className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] bg-primary text-white transition-colors hover:bg-primary-deep focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas lg:hidden"
          >
            <WhatsAppIcon className="size-5" />
          </a>

          <button
            type="button"
            className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] border border-line bg-white text-ink transition-colors hover:bg-tint-soft focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas lg:hidden"
            aria-label={open ? 'Tutup menu' : 'Buka menu'}
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpenOnRoute(open ? null : routeKey)}
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>

        {open && (
          <div
            id="mobile-menu"
            className="absolute inset-x-0 top-full border-b border-line bg-canvas shadow-soft lg:hidden"
          >
            <Container className="py-4">
              <nav aria-label="Navigasi utama mobile" className="flex flex-col">
                {navItems.map((item) => {
                  const active = item.to === '/blog' && isBlog
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={closeMenu}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex min-h-12 items-center justify-between border-b border-line-soft text-base transition-colors last:border-b-0',
                        active
                          ? 'font-semibold text-primary'
                          : 'font-medium text-ink hover:text-primary',
                      )}
                    >
                      {item.label}
                      <ArrowUpRight className="size-4 text-muted" aria-hidden="true" />
                    </Link>
                  )
                })}
              </nav>
              <Button asChild size="lg" className="mt-4 w-full">
                <a href={whatsappLink} target="_blank" rel="noopener noreferrer">
                  <WhatsAppIcon className="size-4" />
                  Konsultasi via WhatsApp
                </a>
              </Button>
            </Container>
          </div>
        )}
      </Container>
    </header>
  )
}
