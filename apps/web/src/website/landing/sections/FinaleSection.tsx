import { useRef } from 'react'
import { Link } from 'react-router-dom'

import { useScrollProgress } from '../useReveal.ts'
import { spell, venueFacts } from '../venueFacts.ts'

export function FinaleSection() {
  const ref = useRef<HTMLElement>(null)
  useScrollProgress(ref)

  return (
    <section ref={ref} id="book" className="lx-finale" aria-labelledby="lx-finale-title">
      <img className="lx-finale__img" src="/landing/scene-your-lane.webp" alt="" loading="lazy" decoding="async" />
      <div className="lx-finale__shade" aria-hidden="true" />
      <div className="lx-wrap lx-finale__inner">
        <p className="lx-kicker" data-reveal>
          <span>§ 05</span> Your lane
        </p>
        <h2 id="lx-finale-title" className="lx-display lx-display--xl" data-reveal>
          Your lane{' '}
          <em>is waiting.</em>
        </h2>
        <p className="lx-lede" data-reveal>
          Pick a date, a time and one of {spell(venueFacts.laneCount)} lanes. It takes one short form, and the lane is held
          for you for {venueFacts.holdMinutes} minutes while you finish.
        </p>
        <div className="lx-finale__actions" data-reveal>
          <Link className="lx-btn lx-btn--primary lx-btn--lg" to="/book">
            Book your lane
            <span className="lx-btn__arrow" aria-hidden="true">
              →
            </span>
          </Link>
          <p className="lx-finale__meta">
            <span>{venueFacts.lanePrice} per session</span>
            <span>Up to {venueFacts.maxBowlers} bowlers</span>
            <span>Up to {venueFacts.bookingWindowDays} days ahead</span>
          </p>
        </div>
      </div>
    </section>
  )
}
