import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Search, X } from 'lucide-react'
import { Seo } from '@/components/seo/seo'
import { Container } from '@/components/layout/container'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SectionLabel } from '@/components/ui/section-label'
import { CtaSection } from '@/features/landing/components/cta-section'
import { FeaturedPostCard } from '@/features/blog/components/featured-post-card'
import { PostCard } from '@/features/blog/components/post-card'
import { usePosts } from '@/features/blog/hooks/use-posts'
import {
  filterPosts,
  getPostNumber,
} from '@/features/blog/lib/format'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { BLOG_CATEGORIES, type BlogCategory } from '@/types/blog'

type CategoryFilter = BlogCategory | 'Semua'

function parseCategory(value: string | null): CategoryFilter {
  return BLOG_CATEGORIES.includes(value as BlogCategory)
    ? (value as BlogCategory)
    : 'Semua'
}

function BlogGridSkeleton() {
  return (
    <div
      className="grid gap-6 md:grid-cols-2 lg:grid-cols-3"
      role="status"
      aria-label="Memuat artikel"
    >
      {[0, 1, 2, 3, 4, 5].map((item) => (
        <div
          key={item}
          className="h-[420px] animate-pulse rounded-[18px] border border-line bg-white/80"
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
  )
}

export default function BlogPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [query, setQuery] = useState(() => searchParams.get('q') ?? '')
  const [category, setCategory] = useState<CategoryFilter>(() =>
    parseCategory(searchParams.get('kategori')),
  )
  const debouncedQuery = useDebouncedValue(query, 250)
  const { data, isPending, isError, refetch } = usePosts()

  const posts = useMemo(() => data ?? [], [data])
  const filtered = useMemo(
    () => filterPosts(posts, { query: debouncedQuery, category }),
    [posts, debouncedQuery, category],
  )

  const activeQuery = debouncedQuery.trim()
  const hasActiveFilter = activeQuery.length > 0 || category !== 'Semua'

  useEffect(() => {
    const next = new URLSearchParams()
    if (activeQuery) next.set('q', activeQuery)
    if (category !== 'Semua') next.set('kategori', category)
    setSearchParams(next, { replace: true })
  }, [activeQuery, category, setSearchParams])

  const featured = hasActiveFilter
    ? undefined
    : (posts.find((post) => post.featured) ?? posts[0])
  const gridPosts = hasActiveFilter
    ? filtered
    : posts.filter((post) => post.slug !== featured?.slug)

  const numberBySlug = new Map(
    posts.map((post, index) => [post.slug, getPostNumber(index)]),
  )

  function resetFilters() {
    setQuery('')
    setCategory('Semua')
  }

  const countLabel = `${filtered.length} artikel`

  return (
    <>
      <Seo
        title="Blog & Panduan"
        description="Panduan, catatan operasional, arsitektur, dan pembayaran untuk kantin kampus, kafe, dan multi-outlet dari tim POS Basic."
        path="/blog"
      />

      <section className="relative overflow-hidden bg-canvas pb-10 pt-12 lg:pb-12 lg:pt-16">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 top-4 h-72 w-72 rounded-full bg-tint/70"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-24 top-28 h-12 w-12 rounded-[16px] bg-accent"
        />
        <Container className="relative">
          <SectionLabel>Blog &amp; Panduan</SectionLabel>
          <h1 className="mt-4 max-w-3xl text-balance text-[38px] font-bold leading-[1.08] tracking-[-0.035em] text-ink sm:text-[48px] lg:text-[54px]">
            Catatan dan panduan untuk kantin kampus hingga kafe.
          </h1>
          <p className="mt-5 max-w-2xl text-pretty text-[16px] leading-8 text-muted sm:text-[17px]">
            Kumpulan tulisan tentang operasional, keamanan data, realtime, dan
            pembayaran untuk sistem POS yang dipakai sehari-hari.
          </p>
        </Container>
      </section>

      <section className="bg-canvas pb-16 lg:pb-20">
        <Container>
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-[24px] font-semibold tracking-[-0.02em] text-ink">
                Jelajahi tulisan
              </h2>
              <p className="mt-1 text-sm font-medium text-muted" aria-live="polite">
                {countLabel}
                {hasActiveFilter ? ' sesuai pencarian' : ' tersedia'}
              </p>
            </div>

            <form
              role="search"
              className="relative w-full lg:max-w-sm"
              onSubmit={(event) => event.preventDefault()}
            >
              <label htmlFor="blog-search" className="sr-only">
                Cari artikel
              </label>
              <Search
                className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <Input
                id="blog-search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Cari artikel, mis. QRIS..."
                className="pl-11 pr-12"
                autoComplete="off"
                inputMode="search"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Hapus pencarian"
                  className="absolute right-1 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-muted transition-colors hover:bg-tint-soft hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              )}
            </form>
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            {(['Semua', ...BLOG_CATEGORIES] as const).map((item) => {
              const active = category === item
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategory(item)}
                  className={
                    active
                      ? 'inline-flex h-11 items-center rounded-full border border-primary bg-primary px-4 text-sm font-semibold text-white transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas'
                      : 'inline-flex h-11 items-center rounded-full border border-line bg-white px-4 text-sm font-medium text-ink transition-colors hover:border-primary/30 hover:bg-tint-soft focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas'
                  }
                >
                  {item}
                </button>
              )
            })}
          </div>

          {hasActiveFilter && (
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
              <span>
                Filter aktif
                {activeQuery ? (
                  <>
                    {' '}
                    untuk <strong className="font-semibold text-ink">“{activeQuery}”</strong>
                  </>
                ) : null}
                {category !== 'Semua' ? (
                  <>
                    {' '}
                    di kategori{' '}
                    <strong className="font-semibold text-ink">{category}</strong>
                  </>
                ) : null}
                .
              </span>
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex min-h-11 items-center rounded font-semibold text-primary underline decoration-primary/40 underline-offset-4 transition-colors hover:text-primary-deep focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40"
              >
                Reset filter
              </button>
            </div>
          )}

          <div className="mt-8">
            {isPending && <BlogGridSkeleton />}

            {isError && (
              <div className="rounded-[20px] border border-line bg-white px-6 py-14 text-center">
                <h2 className="text-xl font-semibold text-ink">
                  Artikel belum bisa dimuat.
                </h2>
                <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted">
                  Periksa koneksi Anda, lalu coba lagi. Konten tidak dihapus.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-5"
                  onClick={() => void refetch()}
                >
                  Coba lagi
                </Button>
              </div>
            )}

            {!isPending && !isError && filtered.length === 0 && (
              <div className="rounded-[20px] border border-line bg-white px-6 py-14 text-center">
                <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-tint text-primary">
                  <Search className="size-5" aria-hidden="true" />
                </span>
                <h2 className="mt-4 text-xl font-semibold text-ink">
                  {hasActiveFilter
                    ? 'Belum ada artikel yang cocok.'
                    : 'Belum ada artikel yang diterbitkan.'}
                </h2>
                <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted">
                  {hasActiveFilter
                    ? 'Coba kata kunci lain atau pilih kategori yang berbeda.'
                    : 'Pantau terus blog kami untuk panduan terbaru seputar POS.'}
                </p>
                {hasActiveFilter && (
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-5"
                    onClick={resetFilters}
                  >
                    Reset pencarian &amp; filter
                  </Button>
                )}
              </div>
            )}

            {!isPending && !isError && filtered.length > 0 && (
              <>
                {featured && (
                  <div className="mb-10">
                    <FeaturedPostCard
                      post={featured}
                      number={numberBySlug.get(featured.slug) ?? '01'}
                    />
                  </div>
                )}

                {gridPosts.length > 0 && (
                  <div>
                    {featured && (
                      <h2 className="mb-5 text-[22px] font-semibold tracking-[-0.02em] text-ink">
                        Artikel lainnya
                      </h2>
                    )}
                    <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                      {gridPosts.map((post) => (
                        <PostCard
                          key={post.id}
                          post={post}
                          number={numberBySlug.get(post.slug) ?? '01'}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </Container>
      </section>

      <CtaSection />
    </>
  )
}
