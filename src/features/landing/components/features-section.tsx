import { Container } from '@/components/layout/container'
import { SectionLabel } from '@/components/ui/section-label'
import { productFeatures } from '../data/content'

export function FeaturesSection() {
  return (
    <section
      id="keunggulan"
      className="scroll-mt-24 border-y border-line-soft bg-tint-soft py-20 lg:py-28"
    >
      <Container>
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <SectionLabel>Keunggulan</SectionLabel>
            <h2 className="mt-4 text-balance text-[32px] font-bold leading-[1.12] tracking-[-0.03em] text-ink sm:text-[40px]">
              Semua yang dibutuhkan operasional kantin dan kafe.
            </h2>
          </div>
          <p className="max-w-md text-[15px] leading-7 text-muted lg:pb-1">
            Dari pemesanan di meja sampai pesanan tiba di dapur, setiap bagian
            dirancang agar staf bekerja lebih tenang dan pelanggan dilayani
            lebih cepat.
          </p>
        </div>

        <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {productFeatures.map((feature, index) => {
            const Icon = feature.icon
            return (
              <li
                key={feature.title}
                className="group rounded-[20px] border border-line bg-white p-6 transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-soft"
              >
                <div className="flex items-start justify-between gap-4">
                  <span className="flex h-12 w-12 items-center justify-center rounded-[14px] bg-tint text-primary">
                    <Icon className="size-[22px]" aria-hidden="true" />
                  </span>
                  <span className="text-xs font-semibold tabular-nums tracking-[0.08em] text-primary">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                </div>
                <h3 className="mt-5 text-pretty text-[19px] font-semibold leading-snug tracking-[-0.01em] text-ink">
                  {feature.title}
                </h3>
                <p className="mt-2.5 text-[15px] leading-7 text-muted">
                  {feature.description}
                </p>
              </li>
            )
          })}
        </ul>
      </Container>
    </section>
  )
}
