import { Link } from 'react-router-dom'

import { BrandMark } from '../LandingNav.tsx'
import { venueFacts } from '../venueFacts.ts'

export function LandingFooter() {
  const year = new Date().getFullYear()

  return (
    <footer className="lx-foot">
      <div className="lx-wrap">
        <div className="lx-foot__top">
          <p className="lx-foot__tag">
            Bowl <em>different.</em>
          </p>
          <Link className="lx-btn lx-btn--primary" to="/book">
            Book your lane
            <span className="lx-btn__arrow" aria-hidden="true">
              →
            </span>
          </Link>
        </div>

        <div className="lx-foot__cols">
          <div className="lx-foot__brand">
            <BrandMark />
            <p>A four-lane bowling hall in Karachi. Reserve a lane online, arrive, and play.</p>
          </div>
          <div>
            <h3>Visit</h3>
            <p>{venueFacts.city}</p>
            <p>
              Daily, {venueFacts.opens} – {venueFacts.closes} {venueFacts.timezoneLabel}
            </p>
          </div>
          <div>
            <h3>Explore</h3>
            <ul>
              <li>
                <a href="#tour">The tour</a>
              </li>
              <li>
                <a href="#lanes">Lanes</a>
              </li>
              <li>
                <a href="#how">How it works</a>
              </li>
              <li>
                <a href="#visit">Plan your visit</a>
              </li>
            </ul>
          </div>
          <div>
            <h3>Bookings</h3>
            <ul>
              <li>
                <Link to="/book">Book a lane online</Link>
              </li>
              <li>
                <Link to="/staff/login">Staff sign in</Link>
              </li>
            </ul>
          </div>
        </div>

        <p className="lx-foot__word" aria-hidden="true">
          BOWLBOX
        </p>

        <div className="lx-foot__base">
          <p>© {year} BowlBox. All rights reserved.</p>
          <p>Lanes 01–04 · {venueFacts.city}</p>
        </div>
      </div>
    </footer>
  )
}
