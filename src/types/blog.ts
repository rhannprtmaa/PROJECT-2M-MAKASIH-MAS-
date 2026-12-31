export const BLOG_CATEGORIES = [
  'Panduan',
  'Operasional',
  'Arsitektur',
  'Pembayaran',
  'Studi Kasus',
] as const

export type BlogCategory = (typeof BLOG_CATEGORIES)[number]

export interface BlogPost {
  id: string
  slug: string
  title: string
  excerpt: string
  content: string
  category: BlogCategory
  author: string
  readingMinutes: number
  featured: boolean
  coverUrl: string | null
  publishedAt: string
  createdAt?: string
  updatedAt?: string
}

export interface BlogPostRow {
  id: string
  slug: string
  title: string
  excerpt: string
  content: string
  category: string
  author: string
  reading_minutes: number
  featured: boolean
  cover_url: string | null
  published_at: string
  created_at?: string
  updated_at?: string
}
