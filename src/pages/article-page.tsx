import { useMemo } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import { buildWhatsAppLink, siteConfig } from '@/config/site'
import { Seo } from '@/components/seo/seo'
import { Container } from '@/components/layout/container'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { WhatsAppIcon } from '@/components/ui/icons'
import { ArticleContent } from '@/features/blog/components/article-content'
import { PostCard } from '@/features/blog/components/post-card'
import { PostCover } from '@/features/blog/components/post-cover'
import { usePosts } from '@/features/blog/hooks/use-posts'
import {
  formatDate,
  getInitials,
  getPostNumber,
  relatedPosts,
} from '@/features/blog/lib/format'

function ArticleLoading() {
  return (
    <Container className="animate-pulse py-12 lg:py-16" role="status" aria-label="Memuat artikel">
      <div className="h-4 w-56 rounded bg-tint/70" />
      <div className="mt-8 h-7 w-28 rounded-full bg-tint/70" />
      <div className="mt-5 h-12 w-full max-w-3xl rounded bg-tint/70" />
      <div className="mt-3 h-12 w-4/5 max-w-2xl rounded bg-tint/70" />
      <div className="mt-6 h-5 w-full max-w-2xl rounded bg-tint/50" />
      <div className="mt-10 h-[260px] w-full rounded-[24px] bg-tint/70 sm:h-[360px]" />
    </Container>
  )
}

function ArticleState({
  title,
  description,
  showRetry,
  onRetry,
}: {
  title: string
  description: string
  showRetry?: boolean
  onRetry?: () => void
}) {
  return (
    <Container className="py-20 lg:py-28">
      <div className="mx-auto max-w-xl rounded-[24px] border border-line bg-white px-6 py-12 text-center">
        <Badge variant="primary">Artikel</Badge>
        <h1 className="mt-4 text-balance text-[28px] font-bold leading-tight tracking-[-0.03em] text-ink sm:text-[34px]">
          {title}
        </h1>
        <p className="mt-3 text-[15px] leading-7 text-muted">{description}</p>
        <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
          {showRetry && onRetry && (
            <Button type="button" variant="outline" onClick={onRetry}>
              Coba lagi
            </Button>
          )}
          <Button asChild>
            <Link to="/blog">
              <ArrowLeft className="size-4" aria-hidden="true" />
              Kembali ke Blog
            </Link>
          </Button>
        </div>
      </div>
    </Container>
  )
}

export default function ArticlePage() {
  const { slug = '' } = useParams<{ slug: string }>()
  const { data, isPending, isError, refetch } = usePosts()
  const posts = useMemo(() => data ?? [], [data])
  const post = posts.find((item) => item.slug === slug)

  const jsonLd = useMemo(() => {
    if (!post) return null
    return {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: post.title,
      description: post.excerpt,
      datePublished: post.publishedAt,
      dateModified: post.updatedAt ?? post.publishedAt,
      author: { '@type': 'Person', name: post.author },
      publisher: {
        '@type': 'Organization',
        name: siteConfig.name,
        url: siteConfig.url,
      },
      mainEntityOfPage: `${siteConfig.url}/blog/${post.slug}`,
    }
  }, [post])

  if (isPending) {
    return (
      <>
        <Seo title="Memuat artikel" path={`/blog/${slug}`} />
        <ArticleLoading />
      </>
    )
  }

  if (isError) {
    return (
      <>
        <Seo title="Artikel belum bisa dimuat" path={`/blog/${slug}`} />
        <ArticleState
          title="Artikel belum bisa dimuat."
          description="Periksa koneksi Anda, lalu coba lagi. Konten tidak dihapus."
          showRetry
          onRetry={() => void refetch()}
        />
      </>
    )
  }

  if (!post) {
    return (
      <>
        <Seo title="Artikel tidak ditemukan" path={`/blog/${slug}`} />
        <ArticleState
          title="Artikel tidak ditemukan."
          description="Tautan mungkin sudah berubah atau artikel belum diterbitkan. Jelajahi artikel lain di blog kami."
        />
      </>
    )
  }

  const postIndex = posts.findIndex((item) => item.slug === post.slug)
  const number = getPostNumber(postIndex)
  const related = relatedPosts(posts, post, 3)
  const numberBySlug = new Map(
    posts.map((item, index) => [item.slug, getPostNumber(index)]),
  )

  return (
    <>
      <Seo
        title={post.title}
        description={post.excerpt}
        path={`/blog/${post.slug}`}
        type="article"
        publishedTime={post.publishedAt}
        author={post.author}
        jsonLd={jsonLd}
      />

      <article>
        <header className="bg-canvas pb-8 pt-8 lg:pt-10">
          <Container>
            <nav aria-label="Breadcrumb">
              <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
                <li>
                  <Link
                    to="/"
                    className="inline-flex min-h-11 items-center rounded px-1 transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40"
                  >
                    Beranda
                  </Link>
                </li>
                <li aria-hidden="true">
                  <ChevronRight className="size-3.5" />
                </li>
                <li>
                  <Link
                    to="/blog"
                    className="inline-flex min-h-11 items-center rounded px-1 transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40"
                  >
                    Blog
                  </Link>
                </li>
                <li aria-hidden="true">
                  <ChevronRight className="size-3.5" />
                </li>
                <li aria-current="page" className="px-1 text-ink">
                  {post.category}
                </li>
              </ol>
            </nav>

            <div className="mt-3 max-w-4xl">
              <Badge variant="primary">{post.category}</Badge>
              <h1 className="mt-5 text-balance text-[34px] font-bold leading-[1.08] tracking-[-0.035em] text-ink sm:text-[46px] lg:text-[52px]">
                {post.title}
              </h1>
              <p className="mt-5 max-w-3xl text-pretty text-[17px] leading-8 text-muted">
                {post.excerpt}
              </p>

              <div className="mt-7 flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-white"
                >
                  {getInitials(post.author)}
                </span>
                <div>
                  <p className="text-sm font-semibold leading-5 text-ink">
                    {post.author}
                  </p>
                  <p className="mt-0.5 text-xs font-medium leading-5 text-muted">
                    {formatDate(post.publishedAt)} · {post.readingMinutes} menit
                    baca
                  </p>
                </div>
              </div>
            </div>
          </Container>
        </header>

        <Container>
          <PostCover
            category={post.category}
            number={number}
            readingMinutes={post.readingMinutes}
            coverUrl={post.coverUrl}
            variant="article"
            className="h-[260px] rounded-[24px] sm:h-[360px] lg:h-[400px]"
          />
        </Container>

        <div className="bg-canvas py-12 lg:py-16">
          <Container>
            <div className="mx-auto max-w-[760px]">
              <ArticleContent content={post.content} />

              <aside className="mt-12 rounded-[22px] bg-tint p-6 sm:flex sm:items-center sm:justify-between sm:gap-6 sm:p-8">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
                    Dari POS Basic
                  </p>
                  <h2 className="mt-2 text-pretty text-[22px] font-semibold leading-snug tracking-[-0.02em] text-ink">
                    Tertarik menerapkan alur ini di kantin atau kafe Anda?
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-ink/70">
                    Konsultasikan kebutuhan dan pilih paket yang paling sesuai.
                  </p>
                </div>
                <Button asChild size="lg" className="mt-5 w-full shrink-0 sm:mt-0 sm:w-auto">
                  <a
                    href={buildWhatsAppLink(
                      `Halo POS Basic, saya membaca artikel "${post.title}" dan ingin konsultasi.`,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <WhatsAppIcon className="size-4" />
                    Konsultasi via WhatsApp
                  </a>
                </Button>
              </aside>

              <div className="mt-10">
                <Link
                  to="/blog"
                  className="inline-flex min-h-11 items-center gap-2 rounded text-sm font-semibold text-primary transition-colors hover:text-primary-deep focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
                >
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  Kembali ke semua artikel
                </Link>
              </div>
            </div>
          </Container>
        </div>

        {related.length > 0 && (
          <section
            aria-labelledby="related-heading"
            className="border-t border-line-soft bg-canvas pb-20 pt-14 lg:pb-24"
          >
            <Container>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
                    Baca selanjutnya
                  </p>
                  <h2
                    id="related-heading"
                    className="mt-2 text-[28px] font-bold leading-tight tracking-[-0.025em] text-ink sm:text-[32px]"
                  >
                    Artikel terkait
                  </h2>
                </div>
                <Link
                  to="/blog"
                  className="inline-flex min-h-11 items-center self-start rounded text-sm font-semibold text-primary transition-colors hover:text-primary-deep focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 sm:self-auto"
                >
                  Semua artikel →
                </Link>
              </div>
              <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                {related.map((item) => (
                  <PostCard
                    key={item.id}
                    post={item}
                    number={numberBySlug.get(item.slug) ?? '01'}
                  />
                ))}
              </div>
            </Container>
          </section>
        )}
      </article>
    </>
  )
}
