import { useRef } from 'react'

import { useScrollProgress } from '../useReveal.ts'
import { venueFacts } from '../venueFacts.ts'

const BAND = ['Four lanes', 'Warm light', 'Polished boards', `Open till ${venueFacts.closes.toLowerCase()}`, 'Bowl different']

export function AtmosphereSection() {
  const heroRef = useRef<HTMLDivElement>(null)
  const bandRef = useRef<HTMLDivElement>(null)
  useScrollProgress(heroRef)
  useScrollProgress(bandRef)

  return (
    <section id="atmosphere" className="lx-atmos" aria-labelledby="lx-atmos-title">
      <div ref={heroRef} className="lx-atmos__hero">
        <img
          className="lx-atmos__img"
          src="/landing/atmo-lane.webp"
          alt="A bowling ball rolling down a polished lane toward lit pins, rendered in warm amber light"
          loading="lazy"
          decoding="async"
        />
        <div className="lx-atmos__shade" aria-hidden="true" />
        <div className="lx-wrap lx-atmos__statement">
          <p className="lx-kicker" data-reveal>
            <span>§ 03</span> Atmosphere
          </p>
          <h2 id="lx-atmos-title" className="lx-display lx-display--xl" data-reveal>
            Made for the{' '}
            <em>hours after dark.</em>
          </h2>
        </div>
      </div>

      <div className="lx-wrap lx-atmos__grid">
        <figure className="lx-atmos__fig lx-atmos__fig--a" data-reveal>
          <img
            src="/landing/atmo-sign.webp"
            alt="The halo-lit BowlBox sign above glass doors"
            loading="lazy"
            decoding="async"
          />
          <figcaption>
            <span>01</span> Arrive
          </figcaption>
        </figure>

        <div className="lx-atmos__text" data-reveal>
          <p className="lx-atmos__quote">
            A small hall, done properly: warm light, dark wood, and nothing between you and the pins.
          </p>
          <p>
            BowlBox is built around the game itself. Four lanes, polished boards and lighting that sets the mood
            without stealing the show — so the only thing anyone is watching is the next roll.
          </p>
          <p>
            Open every day from {venueFacts.opens} until {venueFacts.closes.toLowerCase()}, with the last session
            starting at {venueFacts.lastStart}.
          </p>
        </div>

        <figure className="lx-atmos__fig lx-atmos__fig--b" data-reveal>
          <img
            src="/landing/atmo-pins.webp"
            alt="Pins scattering on the deck at the moment of a strike"
            loading="lazy"
            decoding="async"
          />
          <figcaption>
            <span>02</span> Strike
          </figcaption>
        </figure>
      </div>

      <div ref={bandRef} className="lx-band" aria-hidden="true">
        <div className="lx-band__row">
          {[...BAND, ...BAND, ...BAND].map((word, i) => (
            <span key={`${word}-${i}`}>
              {word}
              <i />
            </span>
          ))}
        </div>
      </div>
    </section>
  )
}
