import { useEffect, useRef } from 'react'

import { CinematicJourney } from './landing/journey/CinematicJourney.tsx'
import { LandingNav } from './landing/LandingNav.tsx'
import { AtmosphereSection } from './landing/sections/AtmosphereSection.tsx'
import { FinaleSection } from './landing/sections/FinaleSection.tsx'
import { HowItWorksSection } from './landing/sections/HowItWorksSection.tsx'
import { LandingFooter } from './landing/sections/LandingFooter.tsx'
import { LanesSection } from './landing/sections/LanesSection.tsx'
import { VisitSection } from './landing/sections/VisitSection.tsx'
import { useReveal } from './landing/useReveal.ts'
import './landing/landing.css'

export function HomePage() {
  const rootRef = useRef<HTMLDivElement>(null)
  useReveal(rootRef)

  useEffect(() => {
    document.title = 'BowlBox | Bowl Different — Four Lanes in Karachi'
  }, [])

  return (
    <div ref={rootRef} className="lx">
      <a className="lx-skiplink" href="#lanes">
        Skip the tour
      </a>
      <LandingNav />
      <main id="main-content">
        <CinematicJourney />
        <LanesSection />
        <HowItWorksSection />
        <AtmosphereSection />
        <VisitSection />
        <FinaleSection />
      </main>
      <LandingFooter />
    </div>
  )
}
