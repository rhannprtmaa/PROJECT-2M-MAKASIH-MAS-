import { Link } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Zap } from 'lucide-react'
import { buildWhatsAppLink } from '@/config/site'
import { Button } from '@/components/ui/button'
import { WhatsAppIcon } from '@/components/ui/icons'
import { Container } from '@/components/layout/container'

const highlights = ['QR table ordering', 'Kasir terpusat', 'Multi-outlet']

const orderItems = [
  { name: 'Kopi susu gula aren', outlet: 'Kedai Minuman', qty: 1, price: 'Rp22.000' },
  { name: 'Nasi ayam geprek', outlet: 'Dapur Utama', qty: 1, price: 'Rp18.000' },
  { name: 'Kentang goreng', outlet: 'Kedai Minuman', qty: 1, price: 'Rp12.000' },
]

function HeroVisual() {
  return (
    <div className="relative mx-auto w-full max-w-[480px] pt-4">
      <div
        aria-hidden="true"
        className="absolute right-0 top-6 h-56 w-56 rounded-full bg-tint sm:h-64 sm:w-64"
      />
      <div
        aria-hidden="true"
        className="absolute right-5 top-0 h-16 w-16 rounded-[20px] bg-accent sm:h-20 sm:w-20"
      />
      <div
        aria-hidden="true"
        className="bg-dots absolute left-1 top-14 h-20 w-20 opacity-70"
      />

      <div className="relative z-10 mx-auto mb-12 w-[calc(100%-1.25rem)] max-w-[400px] rounded-[24px] border border-line bg-white p-5 shadow-card sm:w-full sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-muted">
              Kantin Pagi · Meja 12
            </p>
            <p className="mt-1 text-[22px] font-bold tracking-[-0.02em] text-ink">
              Pesanan #047
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#E2F0FA] px-3 py-1.5 text-[11px] font-semibold text-[#1E536D]">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-[#1E536D]"
            />
            Sedang disiapkan
          </span>
        </div>

        <div className="mt-5 space-y-4 border-t border-line-soft pt-5">
          {orderItems.map((item) => (
            <div key={item.name} className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[15px] font-medium leading-6 text-ink">
                  {item.name}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  {item.outlet} · {item.qty}×
                </p>
              </div>
              <p className="shrink-0 text-sm font-medium tabular-nums text-ink">
                {item.price}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-5 flex items-center justify-between border-t border-line-soft pt-4">
          <span className="text-sm font-medium text-muted">Total</span>
          <span className="text-xl font-bold tracking-[-0.02em] tabular-nums text-ink">
            Rp52.000
          </span>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2 rounded-[12px] bg-tint-soft px-3 py-2.5 text-xs font-medium text-primary">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
            Lunas · diteruskan ke 2 outlet
          </span>
          <span className="shrink-0 tabular-nums text-primary">12.08</span>
        </div>
      </div>

      <div className="absolute bottom-0 left-0 z-20 flex items-center gap-3 rounded-2xl border border-line bg-white px-4 py-3 shadow-soft sm:left-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-white">
          <Zap className="size-4" aria-hidden="true" />
        </span>
        <div>
          <p className="text-xs font-semibold leading-4 text-ink">
            Terkirim ke dapur
          </p>
          <p className="mt-0.5 text-[11px] font-medium leading-4 text-muted">
            ±180 milidetik via realtime
          </p>
        </div>
      </div>
    </div>
  )
}

export function HeroSection() {
  return (
    <section className="relative overflow-hidden bg-canvas">
      <Container className="relative grid items-center gap-14 pb-20 pt-12 lg:grid-cols-[1.04fr_0.96fr] lg:gap-10 lg:pb-28 lg:pt-20">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.13em] text-primary">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-accent"
            />
            POS untuk kantin kampus hingga kafe
          </span>

          <h1 className="mt-6 text-balance text-[40px] font-bold leading-[1.06] tracking-[-0.04em] text-ink sm:text-[52px] lg:text-[60px]">
            Kelola pesanan kantin &amp; kafe,{' '}
            <span className="text-primary">dari satu tempat.</span>
          </h1>

          <p className="mt-6 max-w-xl text-pretty text-[17px] leading-8 text-muted">
            POS Basic membantu kantin kampus, kafe, dan multi-outlet mencatat
            pesanan, menerima pembayaran, dan mengirim pesanan ke dapur secara
            realtime — dengan desain yang bisa disesuaikan.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button asChild size="lg" className="w-full sm:w-auto">
              <a
                href={buildWhatsAppLink()}
                target="_blank"
                rel="noopener noreferrer"
              >
                <WhatsAppIcon className="size-4" />
                Konsultasi via WhatsApp
              </a>
            </Button>
            <Button asChild variant="outline" size="lg" className="w-full sm:w-auto">
              <Link to="/#paket">
                Lihat Paket
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>

          <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2.5 text-sm font-medium text-muted">
            {highlights.map((item) => (
              <li key={item} className="inline-flex items-center gap-2">
                <CheckCircle2
                  className="size-4 text-primary"
                  aria-hidden="true"
                />
                {item}
              </li>
            ))}
          </ul>
        </div>

        <HeroVisual />
      </Container>
    </section>
  )
}
