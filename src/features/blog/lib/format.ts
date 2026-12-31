import type { BlogCategory, BlogPost } from '@/types/blog'

const longDate = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

const shortDate = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

export function formatDate(iso: string) {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : longDate.format(date)
}

export function formatShortDate(iso: string) {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : shortDate.format(date)
}

export function getInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

export function getPostNumber(index: number) {
  return String(index + 1).padStart(2, '0')
}

export interface CoverTheme {
  background: string
  number: string
  chip: string
  label: string
  title: string
  dot: string
  blurb: string
}

export const COVER_THEMES: Record<BlogCategory, CoverTheme> = {
  Panduan: {
    background: 'bg-primary',
    number: 'text-canvas/60',
    chip: 'bg-accent text-accent-deep',
    label: 'text-canvas',
    title: 'text-canvas',
    dot: 'bg-accent',
    blurb: 'Langkah praktis memulai dan merapikan operasional.',
  },
  Operasional: {
    background: 'bg-primary',
    number: 'text-canvas/60',
    chip: 'bg-accent text-accent-deep',
    label: 'text-canvas',
    title: 'text-canvas',
    dot: 'bg-accent',
    blurb: 'Catatan lapangan untuk kantin, kafe, dan tim di belakang layar.',
  },
  Arsitektur: {
    background: 'bg-accent',
    number: 'text-accent-deep/60',
    chip: 'bg-white text-primary',
    label: 'text-accent-deep',
    title: 'text-accent-deep',
    dot: 'bg-primary',
    blurb: 'Cara sistem bekerja di balik layar, dari database hingga realtime.',
  },
  Pembayaran: {
    background: 'bg-primary',
    number: 'text-canvas/60',
    chip: 'bg-accent text-accent-deep',
    label: 'text-canvas',
    title: 'text-canvas',
    dot: 'bg-accent',
    blurb: 'Pilihan dan pertimbangan pembayaran untuk gerai Anda.',
  },
  'Studi Kasus': {
    background: 'bg-tint',
    number: 'text-primary/75',
    chip: 'bg-white text-primary',
    label: 'text-primary',
    title: 'text-primary',
    dot: 'bg-primary',
    blurb: 'Ilustrasi bagaimana alur POS Basic dipakai sehari-hari.',
  },
}

export interface PostFilters {
  query?: string
  category?: BlogCategory | 'Semua'
}

export function filterPosts(posts: BlogPost[], { query, category }: PostFilters) {
  const needle = query?.trim().toLowerCase() ?? ''
  return posts.filter((post) => {
    const matchesCategory =
      !category || category === 'Semua' || post.category === category
    if (!matchesCategory) return false
    if (!needle) return true
    return [post.title, post.excerpt, post.category, post.author]
      .join(' ')
      .toLowerCase()
      .includes(needle)
  })
}

export function relatedPosts(posts: BlogPost[], current: BlogPost, limit = 3) {
  const sameCategory = posts.filter(
    (post) => post.slug !== current.slug && post.category === current.category,
  )
  const others = posts.filter(
    (post) =>
      post.slug !== current.slug &&
      post.category !== current.category &&
      !sameCategory.some((item) => item.slug === post.slug),
  )
  return [...sameCategory, ...others].slice(0, limit)
}
