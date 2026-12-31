import { cn } from '@/lib/utils'
import type { BlogCategory } from '@/types/blog'
import { COVER_THEMES } from '../lib/format'

interface PostCoverProps {
  category: BlogCategory
  number: string
  readingMinutes?: number
  variant?: 'card' | 'featured' | 'article'
  coverUrl?: string | null
  className?: string
}

const numberSize: Record<NonNullable<PostCoverProps['variant']>, string> = {
  card: 'text-[84px] right-3 bottom-0',
  featured: 'text-[128px] right-5 bottom-1 sm:text-[148px]',
  article: 'text-[120px] right-4 bottom-1 sm:text-[170px] sm:right-7',
}

export function PostCover({
  category,
  number,
  readingMinutes,
  variant = 'card',
  coverUrl,
  className,
}: PostCoverProps) {
  const theme = COVER_THEMES[category]

  return (
    <div
      className={cn(
        'relative isolate overflow-hidden rounded-[14px]',
        theme.background,
        className,
      )}
    >
      {coverUrl ? (
        <>
          <img
            src={coverUrl}
            alt=""
            loading="lazy"
            className="absolute inset-0 -z-10 h-full w-full object-cover"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-gradient-to-t from-ink/80 via-ink/25 to-transparent"
          />
        </>
      ) : (
        <>
          <span
            aria-hidden="true"
            className="absolute -right-10 -top-14 h-44 w-44 rounded-full bg-white/10"
          />
          <span
            aria-hidden="true"
            className={cn(
              'absolute left-5 top-16 h-2.5 w-2.5 rounded-full',
              theme.dot,
            )}
          />
          <span
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute select-none font-bold leading-none tracking-[-0.06em] tabular-nums',
              theme.number,
              numberSize[variant],
            )}
          >
            {number}
          </span>
        </>
      )}

      <span
        className={cn(
          'absolute left-4 top-4 z-10 inline-flex items-center rounded-full px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.12em]',
          coverUrl ? 'bg-white text-primary' : theme.chip,
        )}
      >
        {category}
      </span>

      {variant === 'article' && !coverUrl && (
        <div className="absolute inset-x-5 bottom-5 z-10 max-w-[440px] sm:inset-x-8 sm:bottom-7">
          <p
            className={cn(
              'text-[11px] font-semibold uppercase tracking-[0.14em]',
              coverUrl ? 'text-white' : theme.label,
            )}
          >
            {category}
            {readingMinutes ? ` · ${readingMinutes} menit baca` : ''}
          </p>
          <p
            className={cn(
              'mt-2.5 text-pretty text-xl font-semibold leading-snug tracking-[-0.01em] sm:text-[26px]',
              coverUrl ? 'text-white' : theme.title,
            )}
          >
            {coverUrl
              ? 'POS Basic — catatan dan panduan untuk kantin & kafe.'
              : theme.blurb}
          </p>
        </div>
      )}
    </div>
  )
}
