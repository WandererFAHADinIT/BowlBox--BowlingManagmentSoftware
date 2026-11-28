import { useEffect, type RefObject } from 'react'

/**
 * Adds `is-in` to every `[data-reveal]` element inside `root` the first time
 * it scrolls into view. Without IntersectionObserver everything is revealed.
 */
export function useReveal(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const host = root.current
    if (!host) return
    const targets = Array.from(host.querySelectorAll<HTMLElement>('[data-reveal]'))
    if (typeof IntersectionObserver === 'undefined') {
      targets.forEach((el) => el.classList.add('is-in'))
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          entry.target.classList.add('is-in')
          observer.unobserve(entry.target)
        }
      },
      { rootMargin: '0px 0px -12% 0px', threshold: 0.12 },
    )
    targets.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [root])
}

/**
 * Writes the element's scroll progress through the viewport (0 → entering at
 * the bottom, 1 → leaving at the top) into the `--p` custom property.
 */
export function useScrollProgress(target: RefObject<HTMLElement | null>, onProgress?: (p: number) => void) {
  useEffect(() => {
    const el = target.current
    if (!el) return
    let frame = 0
    const read = () => {
      frame = 0
      const rect = el.getBoundingClientRect()
      const vh = window.innerHeight || 1
      const p = Math.min(1, Math.max(0, (vh - rect.top) / (vh + rect.height)))
      el.style.setProperty('--p', p.toFixed(4))
      onProgress?.(p)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read)
    }
    read()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [target, onProgress])
}
