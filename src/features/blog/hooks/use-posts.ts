import { useQuery } from '@tanstack/react-query'
import { fetchPublishedPosts } from '../api/posts'

export const postsQueryKey = ['blog-posts'] as const

export function usePosts() {
  return useQuery({
    queryKey: postsQueryKey,
    queryFn: fetchPublishedPosts,
  })
}
