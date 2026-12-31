import { Container } from '@/components/layout/container'
import { SectionLabel } from '@/components/ui/section-label'
import { flowSteps } from '../data/content'

export function FlowSection() {
  return (
    <section id="alur" className="scroll-mt-24 bg-canvas pb-20 lg:pb-28">
      <Container>
        <div className="relative overflow-hidden rounded-[28px] bg-primary px-6 py-12 text-canvas sm:px-10 lg:px-14 lg:py-16">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-tint/10"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-14 right-16 h-24 w-24 rounded-[24px] bg-accent/15"
          />

          <div className="relative max-w-2xl">
            <SectionLabel tone="light">Cara Kerja</SectionLabel>
            <h2 className="mt-4 text-balance text-[30px] font-bold leading-[1.14] tracking-[-0.03em] text-white sm:text-[38px]">
              Dari meja pelanggan ke dapur, dalam hitungan detik.
            </h2>
            <p className="mt-4 max-w-xl text-[15px] leading-7 text-tint">
              Empat langkah sederhana yang sama untuk kantin satu gerai maupun
              beberapa outlet sekaligus.
            </p>
          </div>

          <ol className="relative mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {flowSteps.map((step, index) => (
              <li
                key={step.title}
                className="rounded-[18px] border border-white/10 bg-white/[0.06] p-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-semibold tabular-nums text-white">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-accent"
                  />
                </div>
                <h3 className="mt-4 text-[17px] font-semibold leading-snug tracking-[-0.01em] text-white">
                  {step.title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-canvas">
                  {step.description}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </Container>
    </section>
  )
}
