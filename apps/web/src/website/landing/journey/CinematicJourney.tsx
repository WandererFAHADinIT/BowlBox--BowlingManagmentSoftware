import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { JOURNEY_SCENES, JOURNEY_WEIGHT, type JourneyCta, type JourneyScene } from './journeyScenes.ts'
import {
  activeSceneIndex,
  buildCameraTimeline,
  clamp,
  copyOpacity,
  layoutScenes,
  spanProgress,
  type SceneSpan,
} from './scrollMath.ts'
import { isCoarsePointer, isWebGLAvailable, prefersReducedMotion } from './webgl.ts'
import type { BowlBoxWorld } from './world/BowlBoxWorld.ts'

type Mode = 'loading' | 'live' | 'poster'

const SKIP_TARGET_ID = 'lanes'
/** Scroll (viewport-heights into the journey) → camera time; C1-smooth across scenes. */
const cameraTimeline = buildCameraTimeline(JOURNEY_SCENES)
const pad = (n: number) => String(n).padStart(2, '0')

/**
 * The pinned, scroll-scrubbed journey into BowlBox.
 *
 * Follows the lets-scroll engine model: the stage is sticky inside a tall
 * track, each scene owns a span of scroll, scroll only drives camera *time*,
 * and each scene's copy lives inside the pinned stage so it is on screen for
 * exactly as long as its shot.
 */
export function CinematicJourney() {
  const trackRef = useRef<HTMLElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const copyRefs = useRef<(HTMLDivElement | null)[]>([])
  const progressRef = useRef<HTMLSpanElement>(null)
  const hintRef = useRef<HTMLDivElement>(null)
  const worldRef = useRef<BowlBoxWorld | null>(null)
  const spansRef = useRef<SceneSpan[]>([])
  const cameraTimeRef = useRef(0)
  const activeRef = useRef(0)

  const [mode, setMode] = useState<Mode>('loading')
  const [worldPainted, setWorldPainted] = useState(false)
  const [active, setActive] = useState(0)

  // ---- 3D world (lazy) ----------------------------------------------------
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    if (prefersReducedMotion() || !isWebGLAvailable()) {
      setMode('poster')
      return
    }

    let cancelled = false
    let world: BowlBoxWorld | null = null
    const lite =
      isCoarsePointer() || window.innerWidth < 900 || (navigator.hardwareConcurrency || 8) <= 4

    const onPointer = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      world?.setPointer((event.clientX / window.innerWidth) * 2 - 1, -((event.clientY / window.innerHeight) * 2 - 1))
    }

    import('./world/BowlBoxWorld.ts')
      .then(({ BowlBoxWorld }) =>
        BowlBoxWorld.create(host, {
          quality: lite ? 'lite' : 'high',
          onFirstFrame: () => {
            if (!cancelled) setWorldPainted(true)
          },
        }),
      )
      .then((created) => {
        if (cancelled) {
          created.dispose()
          return
        }
        world = created
        worldRef.current = created
        created.snapTo(cameraTimeRef.current)
        setMode('live')
        window.addEventListener('pointermove', onPointer, { passive: true })
      })
      .catch(() => {
        if (!cancelled) setMode('poster')
      })

    return () => {
      cancelled = true
      window.removeEventListener('pointermove', onPointer)
      world?.dispose()
      worldRef.current = null
    }
  }, [])

  // ---- scroll engine ------------------------------------------------------
  useEffect(() => {
    const track = trackRef.current
    if (!track) return
    const reduce = prefersReducedMotion()
    const count = JOURNEY_SCENES.length
    let vh = window.innerHeight
    let laidOutWidth = window.innerWidth
    let top = 0
    let frame = 0

    const read = () => {
      frame = 0
      const spans = spansRef.current
      if (!spans.length) return
      const y = window.scrollY

      const index = activeSceneIndex(y, spans)
      const s = cameraTimeline(clamp((y - top) / vh, 0, JOURNEY_WEIGHT))
      cameraTimeRef.current = s
      worldRef.current?.setProgress(s)

      for (let i = 0; i < count; i += 1) {
        const el = copyRefs.current[i]
        if (!el) continue
        const span = spans[i]
        const p = spanProgress(y, span)
        const opacity = copyOpacity(i, count, p, y < span.start, y > span.end)
        let shift: number
        if (i === 0) shift = -p * 5
        else if (i === count - 1) shift = (1 - clamp(p / 0.32)) * 4
        else shift = (0.5 - p) * 4
        el.style.opacity = opacity.toFixed(3)
        el.style.transform = reduce ? 'none' : `translate3d(0, ${shift.toFixed(2)}vh, 0)`
        el.style.visibility = opacity < 0.02 ? 'hidden' : 'visible'
      }

      const total = spans[count - 1].end - top
      if (progressRef.current) {
        progressRef.current.style.transform = `scaleX(${clamp((y - top) / total).toFixed(4)})`
      }
      if (hintRef.current) {
        hintRef.current.style.opacity = clamp(1 - (y - top) / (0.35 * vh)).toFixed(3)
      }

      if (index !== activeRef.current) {
        activeRef.current = index
        setActive(index)
      }
    }

    const layout = () => {
      vh = window.innerHeight
      laidOutWidth = window.innerWidth
      track.style.setProperty('--lj-vh', `${vh}px`)
      top = track.getBoundingClientRect().top + window.scrollY
      spansRef.current = layoutScenes(JOURNEY_SCENES, vh, top)
      read()
    }

    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read)
    }
    const onResize = () => {
      // Phones resize on every URL-bar show/hide; only re-layout on real
      // width changes (rotation) so the page never jumps mid-scroll.
      if (isCoarsePointer() && window.innerWidth === laidOutWidth) return
      layout()
    }

    layout()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', layout)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('orientationchange', layout)
    }
  }, [])

  const jumpTo = useCallback((index: number) => {
    const span = spansRef.current[index]
    if (!span) return
    const last = index === JOURNEY_SCENES.length - 1
    const offset = index === 0 ? 0 : (span.end - span.start) * (last ? 0.8 : 0.5)
    window.scrollTo({ top: span.start + offset, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }, [])

  const skipTour = useCallback(() => {
    document
      .getElementById(SKIP_TARGET_ID)
      ?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
  }, [])

  const renderCta = (cta: JourneyCta, variant: 'primary' | 'ghost') => {
    const className = `lx-btn lx-btn--${variant}`
    if (cta.to) {
      return (
        <Link className={className} to={cta.to}>
          <span>{cta.label}</span>
          {variant === 'primary' ? (
            <span className="lx-btn__arrow" aria-hidden="true">
              →
            </span>
          ) : null}
        </Link>
      )
    }
    return (
      <button type="button" className={className} onClick={cta.action === 'skip' ? skipTour : () => jumpTo(1)}>
        {cta.label}
        <span className="lx-btn__arrow lx-btn__arrow--down" aria-hidden="true">
          ↓
        </span>
      </button>
    )
  }

  const renderTitle = (scene: JourneyScene, index: number) => {
    const lines = scene.title.map((line, i) => (
      <Fragment key={line}>
        {i > 0 ? ' ' : null}
        <span className={`lj-line${i === scene.accentLine ? ' lj-line--accent' : ''}`}>{line}</span>
      </Fragment>
    ))
    return index === 0 ? (
      <h1 id="lj-title" className="lj-copy__title lj-copy__title--hero">
        {lines}
      </h1>
    ) : (
      <h2 className="lj-copy__title">{lines}</h2>
    )
  }

  const sceneCount = JOURNEY_SCENES.length

  return (
    <section
      ref={trackRef}
      id="tour"
      className="lj-track"
      aria-labelledby="lj-title"
      style={{ ['--lj-units' as string]: JOURNEY_WEIGHT + 1 }}
    >
      <div className={`lj-stage lj-stage--${JOURNEY_SCENES[active].placement}`} data-mode={mode}>
        <div className={`lj-posters${mode === 'poster' ? ' is-static' : ''}`} aria-hidden="true">
          {(mode === 'poster' ? JOURNEY_SCENES : JOURNEY_SCENES.slice(0, 1)).map((scene, i) => (
            <picture key={scene.id}>
              {/* Native portrait renders for phones — composed, not cropped. */}
              <source media="(max-aspect-ratio: 4/5)" srcSet={scene.poster.replace(/\.webp$/, '-m.webp')} />
              <img
                className={`lj-poster${i === active || mode !== 'poster' ? ' is-active' : ''}`}
                src={scene.poster}
                alt=""
                decoding="async"
                loading={i === 0 ? 'eager' : 'lazy'}
              />
            </picture>
          ))}
        </div>

        <div ref={hostRef} className={`lj-world${worldPainted ? ' is-painted' : ''}`} aria-hidden="true" />

        <div className="lj-atmos" aria-hidden="true">
          <span className="lj-atmos__vignette" />
          <span className="lj-atmos__grain" />
          <span className="lj-atmos__floor" />
          <span className="lj-crop lj-crop--tl" />
          <span className="lj-crop lj-crop--tr" />
          <span className="lj-crop lj-crop--bl" />
          <span className="lj-crop lj-crop--br" />
        </div>

        <div className="lj-progress" aria-hidden="true">
          <span ref={progressRef} />
        </div>

        <div className="lj-copylayer">
          {JOURNEY_SCENES.map((scene, i) => (
            <div
              key={scene.id}
              ref={(el) => {
                copyRefs.current[i] = el
              }}
              className={`lj-copy lj-copy--${scene.placement}${i === 0 ? ' is-first' : ''}`}
            >
              <p className="lj-copy__eyebrow">
                <span className="lj-copy__index">{pad(i + 1)}</span>
                {scene.eyebrow}
              </p>
              {renderTitle(scene, i)}
              {scene.body ? <p className="lj-copy__body">{scene.body}</p> : null}
              {scene.tags?.length ? (
                <ul className="lj-copy__tags" aria-label="Highlights">
                  {scene.tags.map((tag) => (
                    <li key={tag}>{tag}</li>
                  ))}
                </ul>
              ) : null}
              {scene.primary || scene.secondary ? (
                <div className="lj-copy__actions">
                  {scene.primary ? renderCta(scene.primary, 'primary') : null}
                  {scene.secondary ? renderCta(scene.secondary, 'ghost') : null}
                </div>
              ) : null}
            </div>
          ))}
        </div>

        <nav className="lj-rail" aria-label="Tour chapters">
          <ol>
            {JOURNEY_SCENES.map((scene, i) => (
              <li key={scene.id}>
                <button
                  type="button"
                  className={`lj-rail__item${i === active ? ' is-active' : ''}${i < active ? ' is-past' : ''}`}
                  aria-current={i === active ? 'step' : undefined}
                  onClick={() => jumpTo(i)}
                >
                  <span className="lj-rail__num">{pad(i + 1)}</span>
                  <span className="lj-rail__label">{scene.label}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <p className="lj-counter" aria-hidden="true">
          <span>{pad(active + 1)}</span> / {pad(sceneCount)} · {JOURNEY_SCENES[active].label}
        </p>

        <div ref={hintRef} className="lj-hint" aria-hidden="true">
          <span>Scroll to step inside</span>
          <i />
        </div>

        <button
          type="button"
          className={`lj-skip${active === sceneCount - 1 ? ' is-hidden' : ''}`}
          onClick={skipTour}
        >
          Skip the tour
          <span aria-hidden="true">↓</span>
        </button>
      </div>
    </section>
  )
}
