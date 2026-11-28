import { useCallback, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { useScrollProgress } from '../useReveal.ts'
import { spell, venueFacts } from '../venueFacts.ts'

const STEPS = [
  {
    title: 'Choose a date',
    body: `Bookings open up to ${venueFacts.bookingWindowDays} days ahead, every day of the week.`,
  },
  {
    title: 'Pick a start time',
    body: `Sessions start every ${venueFacts.startEveryMinutes} minutes from ${venueFacts.opens}. The last one begins at ${venueFacts.lastStart}.`,
  },
  {
    title: 'Choose your lane',
    body: `See which of the ${spell(venueFacts.laneCount)} lanes are free at that time and claim yours.`,
  },
  {
    title: 'Confirm the details',
    body: `Party size, optional shoe rental and your contact details. We hold the lane for ${venueFacts.holdMinutes} minutes while you check out.`,
  },
] as const

export function HowItWorksSection() {
  const trackRef = useRef<HTMLDivElement>(null)
  const [reached, setReached] = useState(-1)

  const onProgress = useCallback((p: number) => {
    // The ball travels while the track crosses the middle of the screen.
    const travel = Math.min(1, Math.max(0, (p - 0.28) / 0.34))
    trackRef.current?.style.setProperty('--roll', travel.toFixed(4))
    setReached(travel <= 0 ? -1 : Math.min(STEPS.length - 1, Math.floor(travel * STEPS.length + 0.15)))
  }, [])
  useScrollProgress(trackRef, onProgress)

  return (
    <section id="how" className="lx-section lx-how" aria-labelledby="lx-how-title">
      <div className="lx-wrap">
        <header className="lx-how__head">
          <p className="lx-kicker" data-reveal>
            <span>§ 02</span> How it works
          </p>
          <h2 id="lx-how-title" className="lx-display" data-reveal>
            Booked in{' '}
            <em>four moves.</em>
          </h2>
          <p className="lx-lede" data-reveal>
            The whole reservation happens online, in one short flow — the same four steps every time.
          </p>
        </header>

        <div ref={trackRef} className="lx-how__track">
          <div className="lx-how__rail" aria-hidden="true">
            <span className="lx-how__line" />
            <span className="lx-how__ball" />
          </div>
          <ol className="lx-how__steps">
            {STEPS.map((step, i) => (
              <li key={step.title} className={`lx-step${i <= reached ? ' is-reached' : ''}`}>
                <span className="lx-step__num" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <h3 className="lx-step__title">{step.title}</h3>
                <p className="lx-step__body">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>

        <div className="lx-how__cta" data-reveal>
          <Link className="lx-btn lx-btn--primary" to="/book">
            Start with a date
            <span className="lx-btn__arrow" aria-hidden="true">
              →
            </span>
          </Link>
          <p>No account needed — just your name and contact details.</p>
        </div>
      </div>
    </section>
  )
}
