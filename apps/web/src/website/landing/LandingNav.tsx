import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { BrandMark } from '../../ui/BrandMark.tsx'

export { BrandMark }

const LINKS = [
  { href: '#tour', label: 'The tour' },
  { href: '#lanes', label: 'Lanes' },
  { href: '#how', label: 'How it works' },
  { href: '#visit', label: 'Visit' },
] as const

export function LandingNav() {
  const [open, setOpen] = useState(false)
  const [solid, setSolid] = useState(false)
  const toggleRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let frame = 0
    const read = () => {
      frame = 0
      const tour = document.getElementById('tour')
      const tourBottom = tour ? tour.getBoundingClientRect().bottom : 0
      setSolid(tourBottom < 72)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read)
    }
    read()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        toggleRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    document.documentElement.classList.add('lx-menu-open')
    return () => {
      window.removeEventListener('keydown', onKey)
      document.documentElement.classList.remove('lx-menu-open')
    }
  }, [open])

  const close = () => setOpen(false)

  return (
    <header className={`lx-nav${solid ? ' is-solid' : ''}${open ? ' is-open' : ''}`}>
      <div className="lx-nav__inner">
        <Link className="lx-nav__brand" to="/" aria-label="BowlBox home" onClick={close}>
          <BrandMark />
          <span className="lx-nav__word">
            BOWL<b>BOX</b>
          </span>
        </Link>

        <nav className="lx-nav__links" aria-label="Main">
          {LINKS.map((link) => (
            <a key={link.href} href={link.href}>
              {link.label}
            </a>
          ))}
        </nav>

        <Link className="lx-btn lx-btn--primary lx-btn--sm lx-nav__cta" to="/book">
          Book your lane
        </Link>

        <button
          ref={toggleRef}
          type="button"
          className="lx-nav__toggle"
          aria-expanded={open}
          aria-controls="lx-drawer"
          aria-label={open ? 'Close menu' : 'Open menu'}
          onClick={() => setOpen((value) => !value)}
        >
          <span aria-hidden="true" />
        </button>
      </div>

      <div id="lx-drawer" className="lx-drawer" hidden={!open}>
        <nav aria-label="Mobile">
          <ol>
            {LINKS.map((link, i) => (
              <li key={link.href}>
                <a href={link.href} onClick={close}>
                  <span>{String(i + 1).padStart(2, '0')}</span>
                  {link.label}
                </a>
              </li>
            ))}
          </ol>
          <Link className="lx-btn lx-btn--primary lx-btn--block" to="/book" onClick={close}>
            Book your lane
            <span className="lx-btn__arrow" aria-hidden="true">
              →
            </span>
          </Link>
        </nav>
      </div>
    </header>
  )
}
