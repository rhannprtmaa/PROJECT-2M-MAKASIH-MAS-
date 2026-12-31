import { Check, Palette } from 'lucide-react'
import { packageWhatsAppLink } from '@/config/site'
import { cn } from '@/lib/utils'
import { Container } from '@/components/layout/container'
import { Button } from '@/components/ui/button'
import { WhatsAppIcon } from '@/components/ui/icons'
import { SectionLabel } from '@/components/ui/section-label'
import { packages, type PackagePlan } from '../data/packages'

function PackageCard({ plan }: { plan: PackagePlan }) {
  const highlight = plan.highlight

  return (
    <article
      className={cn(
        'relative flex h-full flex-col rounded-[24px] border p-6 sm:p-7',
        highlight
          ? 'border-primary bg-primary text-canvas shadow-card lg:-translate-y-4'
          : 'border-line bg-white text-ink',
      )}
    >
      {plan.badge && (
        <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-accent px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-accent-deep shadow-soft">
          {plan.badge}
        </span>
      )}

      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-[26px] font-bold leading-none tracking-[-0.03em]">
            {plan.name}
          </h3>
          <p
            className={cn(
              'mt-2.5 text-sm font-medium',
              highlight ? 'text-accent-soft' : 'text-primary',
            )}
          >
            {plan.tagline}
          </p>
        </div>
        <span
          className={cn(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px]',
            highlight ? 'bg-white/10 text-accent-soft' : 'bg-tint text-primary',
          )}
        >
          <Palette className="size-5" aria-hidden="true" />
        </span>
      </div>

      <p
        className={cn(
          'mt-4 text-[15px] leading-7',
          highlight ? 'text-canvas/80' : 'text-muted',
        )}
      >
        {plan.description}
      </p>

      <div
        className={cn(
          'mt-6 rounded-[14px] border p-4',
          highlight
            ? 'border-white/15 bg-white/[0.07]'
            : 'border-line-soft bg-canvas',
        )}
      >
        <p
          className={cn(
            'text-[10px] font-semibold uppercase tracking-[0.14em]',
            highlight ? 'text-white' : 'text-primary',
          )}
        >
          Desain guide · seluruh program POS
        </p>
        <p
          className={cn(
            'mt-1.5 text-sm font-medium leading-6',
            highlight ? 'text-canvas' : 'text-ink',
          )}
        >
          {plan.designGuide}
        </p>
      </div>

      <div
        className={cn(
          'mt-6 border-b pb-6',
          highlight ? 'border-white/15' : 'border-line-soft',
        )}
      >
        <p
          className={cn(
            'text-xs font-medium',
            highlight ? 'text-tint' : 'text-muted',
          )}
        >
          {plan.pricePrefix}
        </p>
        <p className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
          <span className="text-[36px] font-bold leading-none tracking-[-0.03em] tabular-nums">
            {plan.price}
          </span>
          <span
            className={cn(
              'text-sm font-medium',
              highlight ? 'text-tint' : 'text-muted',
            )}
          >
            {plan.period}
          </span>
        </p>
      </div>

      <ul className="mt-6 flex-1 space-y-3.5">
        {plan.features.map((feature) => (
          <li key={feature} className="flex gap-3 text-sm leading-6">
            <span
              className={cn(
                'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full',
                highlight
                  ? 'bg-accent text-accent-deep'
                  : 'bg-tint text-primary',
              )}
            >
              <Check className="size-3" strokeWidth={3} aria-hidden="true" />
            </span>
            <span className={highlight ? 'text-canvas/90' : 'text-ink/90'}>
              {feature}
            </span>
          </li>
        ))}
      </ul>

      <Button
        asChild
        size="lg"
        variant={highlight ? 'accent' : 'primary'}
        className="mt-8 w-full"
      >
        <a
          href={packageWhatsAppLink(plan.name)}
          target="_blank"
          rel="noopener noreferrer"
        >
          <WhatsAppIcon className="size-4" />
          {plan.ctaLabel}
        </a>
      </Button>
    </article>
  )
}

export function PackagesSection() {
  return (
    <section id="paket" className="scroll-mt-24 bg-canvas py-20 lg:py-28">
      <Container>
        <div className="mx-auto max-w-2xl text-center">
          <SectionLabel className="justify-center">Paket Layanan</SectionLabel>
          <h2 className="mt-4 text-balance text-[32px] font-bold leading-[1.12] tracking-[-0.03em] text-ink sm:text-[40px]">
            Tiga paket untuk setiap tahap pertumbuhan.
          </h2>
          <p className="mt-4 text-pretty text-[15px] leading-7 text-muted sm:text-base">
            Pilih paket sesuai skala usaha dan karakter brand Anda. Semua paket
            memakai sistem POS yang sama, dengan pilihan desain guide dan modul
            yang bisa menyesuaikan kebutuhan.
          </p>
        </div>

        <div className="mt-14 grid items-stretch gap-6 lg:mt-16 lg:grid-cols-3 lg:gap-5">
          {packages.map((plan) => (
            <PackageCard key={plan.id} plan={plan} />
          ))}
        </div>

        <p className="mt-10 text-center text-sm leading-6 text-muted">
          Harga dapat menyesuaikan jumlah outlet dan modul pilihan. Klik paket
          untuk konsultasi via WhatsApp.
        </p>
      </Container>
    </section>
  )
}
