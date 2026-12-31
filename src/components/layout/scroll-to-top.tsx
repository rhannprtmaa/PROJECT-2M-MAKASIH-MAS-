import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

/**
 * Scroll ke atas saat pindah halaman, atau ke elemen tujuan saat membuka
 * tautan ber-hash (mis. /#paket).
 */
export function ScrollToTop() {
  const { pathname, hash } = useLocation()

  useEffect(() => {
    if (!hash) {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
      return
    }

    const targetId = hash.slice(1)
    let timer = 0
    const frame = window.requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        const element = document.getElementById(targetId)
        if (!element) return
        const reduceMotion = window.matchMedia(
          '(prefers-reduced-motion: reduce)',
        ).matches
        element.scrollIntoView({
          behavior: reduceMotion ? 'auto' : 'smooth',
          block: 'start',
        })
      }, 80)
    })

    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(timer)
    }
  }, [pathname, hash])

  return null
}
