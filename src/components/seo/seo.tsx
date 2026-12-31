import { useEffect } from 'react'
import { siteConfig } from '@/config/site'

interface SeoProps {
  title: string
  description?: string
  path?: string
  type?: 'website' | 'article'
  publishedTime?: string
  author?: string
  jsonLd?: Record<string, unknown> | null
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(
    `meta[${attr}="${key}"]`,
  )
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

function upsertLink(rel: string, href: string) {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)
  if (!el) {
    el = document.createElement('link')
    el.setAttribute('rel', rel)
    document.head.appendChild(el)
  }
  el.setAttribute('href', href)
}

/**
 * Mengatur title, meta description, canonical, Open Graph, dan JSON-LD
 * sesuai halaman yang sedang dibuka.
 */
export function Seo({
  title,
  description = siteConfig.description,
  path = '/',
  type = 'website',
  publishedTime,
  author,
  jsonLd = null,
}: SeoProps) {
  const fullTitle = title.includes(siteConfig.name)
    ? title
    : `${title} — ${siteConfig.name}`
  const url = `${siteConfig.url}${path}`
  const jsonLdString = jsonLd ? JSON.stringify(jsonLd) : ''

  useEffect(() => {
    document.title = fullTitle
    upsertMeta('name', 'description', description)
    upsertLink('canonical', url)
    upsertMeta('property', 'og:title', fullTitle)
    upsertMeta('property', 'og:description', description)
    upsertMeta('property', 'og:type', type)
    upsertMeta('property', 'og:url', url)
    upsertMeta('property', 'og:site_name', siteConfig.name)
    upsertMeta('property', 'og:locale', siteConfig.locale)
    upsertMeta('name', 'twitter:card', 'summary')

    const scriptId = 'posbasic-page-jsonld'
    document.getElementById(scriptId)?.remove()
    if (jsonLdString) {
      const script = document.createElement('script')
      script.id = scriptId
      script.type = 'application/ld+json'
      script.textContent = jsonLdString
      document.head.appendChild(script)
    }

    if (type === 'article') {
      if (publishedTime) {
        upsertMeta('property', 'article:published_time', publishedTime)
      }
      if (author) upsertMeta('property', 'article:author', author)
    }

    return () => {
      document.getElementById(scriptId)?.remove()
    }
  }, [
    fullTitle,
    description,
    url,
    type,
    publishedTime,
    author,
    jsonLdString,
  ])

  return null
}
