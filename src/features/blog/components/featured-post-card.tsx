import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import type { BlogPost } from '@/types/blog'
import { formatShortDate } from '../lib/format'
import { PostCover } from './post-cover'

interface FeaturedPostCardProps {
  post: BlogPost
  number: string
}

export function FeaturedPostCard({ post, number }: FeaturedPostCardProps) {
  return (
    <article className="grid overflow-hidden rounded-[24px] border border-line bg-white p-4 shadow-[0_24px_60px_-44px_rgba(55,31,24,0.45)] sm:p-5 lg:grid-cols-[1.04fr_0.96fr] lg:gap-8 lg:p-6">
      <Link
        to={`/blog/${post.slug}`}
        tabIndex={-1}
        aria-hidden="true"
        className="block rounded-[14px] focus-visible:outline-none"
      >
        <PostCover
          category={post.category}
          number={number}
          coverUrl={post.coverUrl}
          variant="featured"
          className="h-64 w-full sm:h-80 lg:h-full lg:min-h-[372px]"
        />
      </Link>

      <div className="flex flex-col px-1 pb-2 pt-6 sm:px-2 lg:py-4 lg:pr-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
          Artikel Unggulan
        </p>
        <h2 className="mt-3 text-pretty text-2xl font-bold leading-[1.18] tracking-[-0.03em] text-ink sm:text-[32px]">
          <Link
            to={`/blog/${post.slug}`}
            className="rounded transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-white"
          >
            {post.title}
          </Link>
        </h2>
        <p className="mt-4 text-[15px] leading-7 text-muted sm:text-base">
          {post.excerpt}
        </p>

        <p className="mt-5 text-[13px] font-medium text-muted">
          {post.author} · {formatShortDate(post.publishedAt)} ·{' '}
          {post.readingMinutes} menit baca
        </p>

        <div className="mt-6 lg:mt-auto lg:pt-6">
          <Link
            to={`/blog/${post.slug}`}
            className="inline-flex h-11 items-center gap-2 rounded-[10px] bg-primary px-5 text-sm font-semibold text-white transition-colors hover:bg-primary-deep focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-white"
          >
            Baca artikel
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </article>
  )
}
