import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface SectionLabelProps {
  children: ReactNode
  className?: string
  tone?: 'default' | 'light'
}

export function SectionLabel({ children, className, tone = 'default' }: SectionLabelProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em]',
        tone === 'light' ? 'text-accent-soft' : 'text-primary',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'h-1.5 w-1.5 rounded-full',
          tone === 'light' ? 'bg-accent' : 'bg-accent',
        )}
      />
      {children}
    </span>
  )
}
