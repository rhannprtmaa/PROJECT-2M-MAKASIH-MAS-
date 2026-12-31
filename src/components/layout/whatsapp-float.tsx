import { buildWhatsAppLink } from '@/config/site'
import { WhatsAppIcon } from '@/components/ui/icons'

export function WhatsAppFloat() {
  return (
    <a
      href={buildWhatsAppLink()}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat dengan POS Basic via WhatsApp"
      className="fixed bottom-5 right-4 z-40 inline-flex h-12 items-center gap-2.5 rounded-full bg-primary pl-2 pr-4 text-sm font-semibold text-white shadow-[0_18px_40px_-12px_rgba(55,31,24,0.6)] transition hover:bg-primary-deep focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/50 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas sm:bottom-6 sm:right-6"
    >
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-primary">
        <WhatsAppIcon className="size-4" />
      </span>
      <span className="hidden sm:inline">Chat WhatsApp</span>
      <span className="sm:hidden">WhatsApp</span>
    </a>
  )
}
