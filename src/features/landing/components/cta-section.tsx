import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { buildWhatsAppLink } from '@/config/site'
import { Container } from '@/components/layout/container'
import { Button } from '@/components/ui/button'
import { WhatsAppIcon } from '@/components/ui/icons'
import { SectionLabel } from '@/components/ui/section-label'

export function CtaSection() {
  return (
    <section className="bg-canvas pb-20 pt-20 lg:pb-28 lg:pt-24">
      <Container>
        <div className="relative overflow-hidden rounded-[28px] bg-tint px-6 py-12 sm:px-12 lg:px-16 lg:py-16">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-white/45"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-10 right-24 h-28 w-28 rounded-full bg-accent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-10 top-8 h-5 w-5 rounded-full bg-primary"
          />

          <div className="relative grid items-center gap-8 lg:grid-cols-[1.25fr_0.75fr] lg:gap-12">
            <div>
              <SectionLabel>Siap Mulai?</SectionLabel>
              <h2 className="mt-4 text-balance text-[32px] font-bold leading-[1.1] tracking-[-0.03em] text-ink sm:text-[40px]">
                Siap menata pesanan kantin dan kafe Anda?
              </h2>
              <p className="mt-4 max-w-xl text-[15px] leading-7 text-ink/70 sm:text-base">
                Ceritakan kebutuhan usaha Anda. Tim POS Basic akan membantu
                memilih paket, desain guide, dan langkah implementasi yang
                paling sesuai.
              </p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row lg:flex-col lg:items-stretch">
              <Button asChild size="lg">
                <a
                  href={buildWhatsAppLink()}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <WhatsAppIcon className="size-4" />
                  Konsultasi via WhatsApp
                </a>
              </Button>
              <Button asChild variant="outline" size="lg">
                <Link to="/#paket">
                  Lihat Paket
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}
