import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em]',
  {
    variants: {
      variant: {
        primary: 'bg-primary/10 text-primary',
        accent: 'bg-accent text-accent-deep',
        tint: 'bg-tint text-primary',
        soft: 'bg-tint-soft text-primary',
        outline: 'border border-line bg-white text-muted',
        'on-dark': 'bg-white/10 text-canvas',
      },
    },
    defaultVariants: {
      variant: 'primary',
    },
  },
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}
