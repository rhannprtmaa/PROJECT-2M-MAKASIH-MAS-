import { Outlet } from 'react-router-dom'
import { Footer } from './footer'
import { Header } from './header'
import { ScrollToTop } from './scroll-to-top'
import { WhatsAppFloat } from './whatsapp-float'

export function RootLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <a
        href="#konten"
        className="sr-only z-[60] rounded-[10px] bg-primary px-4 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Lewati ke konten utama
      </a>
      <ScrollToTop />
      <Header />
      <main id="konten" className="flex-1">
        <Outlet />
      </main>
      <Footer />
      <WhatsAppFloat />
    </div>
  )
}
