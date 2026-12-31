import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Container } from '@/components/layout/container'
import { SectionLabel } from '@/components/ui/section-label'
import { PostCard } from '@/features/blog/components/post-card'
import { usePosts } from '@/features/blog/hooks/use-posts'
import { getPostNumber } from '@/features/blog/lib/format'

export function BlogPreviewSection() {
  const { data, isPending, isError, refetch } = usePosts()
  const latest = (data ?? []).slice(0, 3)

  return (
    <section className="border-y border-line-soft bg-tint-soft py-20 lg:py-28">
      <Container>
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <SectionLabel>Blog &amp; Panduan</SectionLabel>
            <h2 className="mt-4 text-balance text-[32px] font-bold leading-[1.12] tracking-[-0.03em] text-ink sm:text-[40px]">
              Catatan terbaru untuk operasional kantin &amp; kafe.
            </h2>
            <p className="mt-4 text-[15px] leading-7 text-muted">
              Panduan praktis, arsitektur, pembayaran, dan cerita operasional
              dari tim POS Basic.
            </p>
          </div>
          <Button asChild variant="outline" className="self-start sm:self-auto">
            <Link to="/blog">
              Semua artikel
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>

        <div className="mt-10">
          {isPending && (
            <div
              className="grid gap-6 md:grid-cols-2 lg:grid-cols-3"
              aria-label="Memuat artikel"
              role="status"
            >
              {[0, 1, 2].map((item) => (
                <div
                  key={item}
                  className="h-[420px] animate-pulse rounded-[18px] border border-line bg-white/70"
                >
                  <div className="m-4 h-36 rounded-[14px] bg-tint/70" />
                  <div className="mx-5 space-y-3">
                    <div className="h-5 w-4/5 rounded bg-tint/70" />
                    <div className="h-4 w-full rounded bg-tint/50" />
                    <div className="h-4 w-2/3 rounded bg-tint/50" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {isError && (
            <div className="rounded-[18px] border border-line bg-white p-8 text-center">
              <p className="text-base font-semibold text-ink">
                Artikel belum bisa dimuat.
              </p>
              <p className="mt-2 text-sm leading-6 text-muted">
                Periksa koneksi Anda, lalu coba lagi.
              </p>
              <Button
                type="button"
                variant="outline"
                className="mt-4"
                onClick={() => void refetch()}
              >
                Coba lagi
              </Button>
            </div>
          )}

          {!isPending && !isError && latest.length > 0 && (
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {latest.map((post, index) => (
                <PostCard key={post.id} post={post} number={getPostNumber(index)} />
              ))}
            </div>
          )}

          {!isPending && !isError && latest.length === 0 && (
            <div className="rounded-[18px] border border-line bg-white p-8 text-center">
              <p className="text-base font-semibold text-ink">
                Belum ada artikel yang diterbitkan.
              </p>
              <p className="mt-2 text-sm leading-6 text-muted">
                Pantau terus blog kami untuk panduan terbaru seputar POS.
              </p>
            </div>
          )}
        </div>
      </Container>
    </section>
  )
}
