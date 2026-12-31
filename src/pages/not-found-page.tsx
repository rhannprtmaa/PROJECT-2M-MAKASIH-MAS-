import { Link } from 'react-router-dom'
import { ArrowLeft, BookOpen } from 'lucide-react'
import { Seo } from '@/components/seo/seo'
import { Container } from '@/components/layout/container'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

export default function NotFoundPage() {
  return (
    <>
      <Seo
        title="Halaman tidak ditemukan"
        description="Halaman yang Anda cari tidak tersedia."
        path="/404"
      />
      <Container className="py-20 lg:py-28">
        <div className="relative mx-auto max-w-2xl overflow-hidden rounded-[28px] border border-line bg-white px-6 py-14 text-center shadow-[0_24px_60px_-44px_rgba(55,31,24,0.45)] sm:px-12">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-tint/70"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-12 -left-10 h-32 w-32 rounded-full bg-accent/50"
          />
          <div className="relative">
            <Badge variant="primary">404</Badge>
            <h1 className="mt-4 text-balance text-[34px] font-bold leading-tight tracking-[-0.03em] text-ink sm:text-[42px]">
              Halaman tidak ditemukan.
            </h1>
            <p className="mx-auto mt-4 max-w-lg text-[16px] leading-8 text-muted">
              Tautan yang Anda buka mungkin sudah berubah atau tidak tersedia.
              Mari kembali ke beranda atau jelajahi artikel di blog kami.
            </p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link to="/">
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  Kembali ke Beranda
                </Link>
              </Button>
              <Button asChild variant="outline" size="lg">
                <Link to="/blog">
                  <BookOpen className="size-4" aria-hidden="true" />
                  Baca Blog
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </Container>
    </>
  )
}
