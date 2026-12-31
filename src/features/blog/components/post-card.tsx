import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import type { BlogPost } from '@/types/blog'
import { formatShortDate } from '../lib/format'
import { PostCover } from './post-cover'

interface PostCardProps {
  post: BlogPost
  number: string
}

export function PostCard({ post, number }: PostCardProps) {
  return (
    <article className="h-full">
      <Link
        to={`/blog/${post.slug}`}
        className="group flex h-full flex-col overflow-hidden rounded-[18px] border border-line bg-white transition-[transform,box-shadow,border-color] duration-300 hover:-translate-y-1 hover:border-primary/30 hover:shadow-card focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
      >
        <div className="p-4 pb-0">
          <PostCover
            category={post.category}
            number={number}
            coverUrl={post.coverUrl}
            variant="card"
            className="h-36"
          />
        </div>
        <div className="flex flex-1 flex-col p-5">
          <h3 className="text-pretty text-[19px] font-semibold leading-[1.35] tracking-[-0.01em] text-ink transition-colors group-hover:text-primary">
            {post.title}
          </h3>
          <p className="mt-3 line-clamp-3 text-sm leading-6 text-muted">
            {post.excerpt}
          </p>
          <div className="mt-auto flex items-center justify-between gap-3 pt-5 text-xs font-medium text-muted">
            <span>
              {formatShortDate(post.publishedAt)} · {post.readingMinutes} menit
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-primary">
              Baca
              <ArrowRight
                className="size-3.5 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </span>
          </div>
        </div>
      </Link>
    </article>
  )
}
