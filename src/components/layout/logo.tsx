import { cn } from '@/lib/utils'

interface LogoProps {
  tone?: 'default' | 'light'
  className?: string
  markOnly?: boolean
}

export function Logo({ tone = 'default', className, markOnly = false }: LogoProps) {
  const mark =
    tone === 'light'
      ? 'bg-canvas [&>span:nth-child(1)]:bg-primary [&>span:nth-child(2)]:bg-primary [&>span:nth-child(3)]:bg-accent'
      : 'bg-primary [&>span:nth-child(1)]:bg-white [&>span:nth-child(2)]:bg-white [&>span:nth-child(3)]:bg-accent'

  return (
    <span className={cn('inline-flex items-center gap-3', className)}>
      <span
        aria-hidden="true"
        className={cn(
          'flex h-9 w-9 shrink-0 flex-col justify-center gap-[3px] rounded-[10px] px-[10px]',
          mark,
        )}
      >
        <span className="h-[2.5px] w-4 rounded-full" />
        <span className="h-[2.5px] w-3 rounded-full" />
        <span className="h-[2.5px] w-[7px] rounded-full" />
      </span>
      {!markOnly && (
        <span
          className={cn(
            'text-[19px] font-semibold leading-none tracking-[-0.02em]',
            tone === 'light' ? 'text-canvas' : 'text-ink',
          )}
        >
          POS Basic
        </span>
      )}
    </span>
  )
}
