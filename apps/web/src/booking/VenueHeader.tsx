import type { VenueSettings } from '@bowlbox/shared'

import { BrandMark, Wordmark } from '../ui/BrandMark.tsx'

interface VenueHeaderProps {
  venue: VenueSettings
  onBookAnother?: () => void
  hideNav?: boolean
  stage?: 1 | 2 | 3
}

export function VenueHeader({
  venue,
  onBookAnother,
  hideNav = false,
  stage,
}: VenueHeaderProps) {
  // Determine active booking stage from existing props
  // Stage 1: Selecting Session & Lane (normal booking form)
  // Stage 2: Hold & Payment Checkout (hideNav is true)
  // Stage 3: Confirmed Booking (onBookAnother is provided)
  const activeStage: 1 | 2 | 3 = stage ?? (onBookAnother ? 3 : hideNav ? 2 : 1)

  return (
    <header className="site-header">
      <div className="site-header__inner">
        <a className="brand" href="/" aria-label="BowlBox Home">
          <BrandMark />
          <span className="brand-copy">
            <Wordmark />
            <small>{venue.name}</small>
          </span>
        </a>

        {/* Compact Booking Progress Indicator */}
        <nav aria-label="Booking steps" className="booking-progress">
          <ol className="progress-steps">
            <li
              className={`progress-step${
                activeStage === 1
                  ? ' is-current'
                  : activeStage > 1
                    ? ' is-completed'
                    : ''
              }`}
              aria-current={activeStage === 1 ? 'step' : undefined}
            >
              <span className="step-dot" aria-hidden="true">
                {activeStage > 1 ? '✓' : '1'}
              </span>
              <span className="step-label">Select Session</span>
            </li>

            <li className="progress-separator" aria-hidden="true" />

            <li
              className={`progress-step${
                activeStage === 2
                  ? ' is-current'
                  : activeStage > 2
                    ? ' is-completed'
                    : ''
              }`}
              aria-current={activeStage === 2 ? 'step' : undefined}
            >
              <span className="step-dot" aria-hidden="true">
                {activeStage > 2 ? '✓' : '2'}
              </span>
              <span className="step-label">Review &amp; Pay</span>
            </li>

            <li className="progress-separator" aria-hidden="true" />

            <li
              className={`progress-step${
                activeStage === 3 ? ' is-current is-completed' : ''
              }`}
              aria-current={activeStage === 3 ? 'step' : undefined}
            >
              <span className="step-dot" aria-hidden="true">
                3
              </span>
              <span className="step-label">Confirmed</span>
            </li>
          </ol>
        </nav>

        <nav className="site-nav" aria-label="Quick navigation">
          {onBookAnother ? (
            <button
              className="nav-book-button"
              type="button"
              onClick={onBookAnother}
            >
              Book another lane
            </button>
          ) : (
            <a className="nav-link nav-home-link" href="/">
              ← Home
            </a>
          )}
        </nav>
      </div>
    </header>
  )
}
