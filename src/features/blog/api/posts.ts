import { isSupabaseConfigured, supabase } from '@/lib/supabase'
import {
  BLOG_CATEGORIES,
  type BlogCategory,
  type BlogPost,
  type BlogPostRow,
} from '@/types/blog'
import { seedPosts } from '../data/seed-posts'

const POST_COLUMNS =
  'id, slug, title, excerpt, content, category, author, reading_minutes, featured, cover_url, published_at, created_at, updated_at'

function isCategory(value: string): value is BlogCategory {
  return (BLOG_CATEGORIES as readonly string[]).includes(value)
}

function mapRow(row: BlogPostRow): BlogPost {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    content: row.content,
    category: isCategory(row.category) ? row.category : 'Panduan',
    author: row.author,
    readingMinutes: row.reading_minutes,
    featured: row.featured,
    coverUrl: row.cover_url,
    publishedAt: row.published_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function sortByNewest(posts: BlogPost[]) {
  return [...posts].sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
  )
}

/**
 * Mengambil artikel terbit dari Supabase. Bila env Supabase belum diisi,
 * situs memakai konten contoh lokal agar bisa langsung dikembangkan.
 */
export async function fetchPublishedPosts(): Promise<BlogPost[]> {
  if (!isSupabaseConfigured || !supabase) {
    return sortByNewest(seedPosts)
  }

  const { data, error } = await supabase
    .from('blog_posts')
    .select(POST_COLUMNS)
    .eq('published', true)
    .order('published_at', { ascending: false })

  if (error) {
    throw new Error('Artikel belum bisa dimuat. Silakan coba lagi.')
  }

  return sortByNewest((data as unknown as BlogPostRow[] | null)?.map(mapRow) ?? [])
}
