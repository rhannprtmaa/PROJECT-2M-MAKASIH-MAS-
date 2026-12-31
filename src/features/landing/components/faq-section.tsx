import { Plus } from 'lucide-react'
import { buildWhatsAppLink } from '@/config/site'
import { Container } from '@/components/layout/container'
import { Button } from '@/components/ui/button'
import { WhatsAppIcon } from '@/components/ui/icons'
import { SectionLabel } from '@/components/ui/section-label'
import { faqs } from '../data/content'

export function FaqSection() {
  return (
    <section id="faq" className="scroll-mt-24 bg-canvas pb-20 lg:pb-28">
      <Container>
        <div className="grid gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-4">
            <SectionLabel>FAQ</SectionLabel>
            <h2 className="mt-4 text-balance text-[32px] font-bold leading-[1.12] tracking-[-0.03em] text-ink sm:text-[38px]">
              Pertanyaan yang sering diajukan.
            </h2>
            <p className="mt-4 text-[15px] leading-7 text-muted">
              Belum menemukan jawaban yang Anda cari? Tim kami siap membantu
              memilih paket dan menjelaskan alurnya lewat WhatsApp.
            </p>
            <Button asChild variant="outline" className="mt-6">
              <a
                href={buildWhatsAppLink()}
                target="_blank"
                rel="noopener noreferrer"
              >
                <WhatsAppIcon className="size-4" />
                Tanya lewat WhatsApp
              </a>
            </Button>
          </div>

          <div className="border-t border-line lg:col-span-7 lg:col-start-6">
            {faqs.map((faq, index) => (
              <details
                key={faq.question}
                open={index === 0}
                className="group border-b border-line"
              >
                <summary className="flex min-h-11 cursor-pointer list-none items-start justify-between gap-5 py-5 text-left text-[17px] font-semibold leading-7 text-ink transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas rounded-[6px]">
                  <span>{faq.question}</span>
                  <span
                    aria-hidden="true"
                    className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-white text-primary transition-transform duration-200 group-open:rotate-45"
                  >
                    <Plus className="size-4" />
                  </span>
                </summary>
                <div className="max-w-2xl pb-6 pr-8 text-[15px] leading-7 text-muted">
                  {faq.answer}
                </div>
              </details>
            ))}
          </div>
        </div>
      </Container>
    </section>
  )
}
