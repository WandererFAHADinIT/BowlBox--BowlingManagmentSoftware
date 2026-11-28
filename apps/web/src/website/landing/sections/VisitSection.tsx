import { Link } from 'react-router-dom'

import { venueFacts } from '../venueFacts.ts'

export function VisitSection() {
  return (
    <section id="visit" className="lx-section lx-visit" aria-labelledby="lx-visit-title">
      <div className="lx-wrap">
        <header className="lx-visit__head">
          <p className="lx-kicker" data-reveal>
            <span>§ 04</span> Plan your visit
          </p>
          <h2 id="lx-visit-title" className="lx-display" data-reveal>
            Good to know{' '}
            <em>before you roll.</em>
          </h2>
        </header>

        <div className="lx-ticket" data-reveal>
          <div className="lx-ticket__col">
            <h3 className="lx-ticket__title">Rates</h3>
            <dl className="lx-ticket__rates">
              <div>
                <dt>Lane session</dt>
                <dd>
                  <strong>{venueFacts.lanePrice}</strong>
                  <span>
                    per lane · {venueFacts.playMinutes} min · up to {venueFacts.maxBowlers} bowlers
                  </span>
                </dd>
              </div>
              <div>
                <dt>Bowling shoes</dt>
                <dd>
                  <strong>{venueFacts.shoePrice}</strong>
                  <span>per pair · optional · sizes {venueFacts.shoeSizes}</span>
                </dd>
              </div>
            </dl>
            <p className="lx-ticket__note">Priced per lane, never per person.</p>
          </div>

          <div className="lx-ticket__col">
            <h3 className="lx-ticket__title">Hours</h3>
            <p className="lx-ticket__hours">
              <span>{venueFacts.opens}</span>
              <span className="lx-ticket__dash" aria-hidden="true">
                —
              </span>
              <span className="lx-sr"> to </span>
              <span>{venueFacts.closes}</span>
            </p>
            <p className="lx-ticket__sub">Every day · {venueFacts.timezoneLabel}</p>
            <dl className="lx-ticket__rows">
              <div>
                <dt>First start</dt>
                <dd>{venueFacts.opens}</dd>
              </div>
              <div>
                <dt>Last start</dt>
                <dd>{venueFacts.lastStart}</dd>
              </div>
              <div>
                <dt>Each session</dt>
                <dd>
                  {venueFacts.playMinutes} min + {venueFacts.resetMinutes} min reset
                </dd>
              </div>
            </dl>
          </div>

          <div className="lx-ticket__col">
            <h3 className="lx-ticket__title">Before you arrive</h3>
            <ol className="lx-ticket__tips">
              <li>
                <strong>Come 10–15 minutes early</strong> to check in, confirm your party and collect shoes.
              </li>
              <li>
                <strong>Bring socks</strong> if you are renting shoes.
              </li>
              <li>
                <strong>Keep your booking reference handy</strong> for the front desk.
              </li>
            </ol>
          </div>

          <div className="lx-ticket__stub">
            <p className="lx-ticket__stub-label">Admit one group</p>
            <p className="lx-ticket__stub-lane">
              Lane <span>__</span>
            </p>
            <Link className="lx-btn lx-btn--primary lx-btn--sm" to="/book">
              Book now
            </Link>
          </div>
        </div>

        <p className="lx-visit__where" data-reveal>
          <span>BowlBox</span> {venueFacts.city}
        </p>
      </div>
    </section>
  )
}
