import { useLayoutEffect } from 'react'
import { useLocation } from 'react-router-dom'

/**
 * Starts every route at the top of the page. BrowserRouter keeps the previous
 * scroll position, so following "Book your lane" from the bottom of the landing
 * page would otherwise open the booking flow half-way down. Hash links are left
 * to the browser so in-page anchors keep working.
 */
export function ScrollToTop() {
  const { pathname, hash } = useLocation()

  useLayoutEffect(() => {
    if (hash) return
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior })
  }, [pathname, hash])

  return null
}
