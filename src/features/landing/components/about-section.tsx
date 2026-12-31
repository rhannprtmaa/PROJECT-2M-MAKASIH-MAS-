import { ArrowRight, Layers, Palette, Zap } from 'lucide-react'
import { Container } from '@/components/layout/container'
import { SectionLabel } from '@/components/ui/section-label'

const audiencePills = [
  'Kantin kampus',
  'Kafe & kedai',
  'Food court / multi-outlet',
]

export function AboutSection() {
  return (
    <section id="tentang" className="scroll-mt-24 bg-canvas pb-20 pt-4 lg:pb-28">
      <Container>
        <div className="grid items-center gap-12 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16">
          <div>
            <SectionLabel>Tentang POS Basic</SectionLabel>
            <h2 className="mt-4 text-balance text-[32px] font-bold leading-[1.12] tracking-[-0.03em] text-ink sm:text-[40px] lg:text-[44px]">
              POS yang tumbuh bersama kantin kampus dan kafe.
            </h2>
            <p className="mt-6 text-[17px] leading-8 text-muted">
              POS Basic dirancang untuk operasional makanan dan minuman yang
              sibuk: pelanggan memindai QR di meja, memilih menu, dan pesanan
              masuk ke kasir dalam satu alur. Setelah lunas, pesanan dipecah
              otomatis ke outlet yang bersangkutan.
            </p>
            <p className="mt-4 text-[15px] leading-7 text-muted">
              Mulai dari satu gerai kantin, lalu berkembang ke beberapa outlet
              atau kafe tanpa mengganti sistem. Desainnya pun bisa mengikuti
              tahap brand Anda — dari desain default hingga custom.
            </p>

            <ul className="mt-8 flex flex-wrap gap-2.5">
              {audiencePills.map((item) => (
                <li
                  key={item}
                  className="inline-flex items-center rounded-full border border-line bg-white px-4 py-2 text-sm font-medium text-ink"
                >
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="relative overflow-hidden rounded-[24px] bg-primary p-7 text-canvas shadow-soft sm:col-span-2">
              <div
                aria-hidden="true"
                className="absolute -right-12 -top-16 h-48 w-48 rounded-full bg-white/[0.07]"
              />
              <div
                aria-hidden="true"
                className="absolute bottom-5 right-6 h-10 w-10 rounded-[12px] bg-accent"
              />
              <span className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-white/10 text-accent-soft">
                <Layers className="size-5" aria-hidden="true" />
              </span>
              <p className="mt-6 text-[11px] font-semibold uppercase tracking-[0.16em] text-accent-soft">
                Satu keranjang
              </p>
              <p className="mt-2 max-w-md text-pretty text-[26px] font-semibold leading-tight tracking-[-0.02em] sm:text-[30px]">
                Pesanan dari banyak outlet, diproses dalam satu alur.
              </p>
              <p className="mt-3 max-w-md text-sm leading-6 text-tint">
                Pelanggan cukup membayar sekali. Dapur tiap outlet menerima
                sub-pesanan yang relevan secara realtime.
              </p>
            </div>

            <div className="rounded-[22px] border border-line bg-white p-6">
              <span className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-tint text-primary">
                <Zap className="size-5" aria-hidden="true" />
              </span>
              <p className="mt-5 text-[32px] font-bold leading-none tracking-[-0.03em] tabular-nums text-ink">
                100–300<span className="ml-1 text-lg font-semibold">ms</span>
              </p>
              <p className="mt-2 text-sm leading-6 text-muted">
                Notifikasi pesanan lunas sampai ke layar outlet.
              </p>
            </div>

            <div className="rounded-[22px] border border-line bg-white p-6">
              <span className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-tint text-primary">
                <Palette className="size-5" aria-hidden="true" />
              </span>
              <p className="mt-5 text-[32px] font-bold leading-none tracking-[-0.03em] text-ink">
                3 <span className="text-lg font-semibold">paket</span>
              </p>
              <p className="mt-2 text-sm leading-6 text-muted">
                Pilihan desain guide: default, pilihan, atau custom.
              </p>
              <a
                href="#paket"
                className="mt-4 inline-flex min-h-11 items-center gap-1.5 rounded text-sm font-semibold text-primary transition-colors hover:text-primary-deep focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-white"
              >
                Lihat paket
                <ArrowRight className="size-4" aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}
