import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { spell, venueFacts } from '../venueFacts.ts'

const pad = (n: number) => String(n).padStart(2, '0')

// Plan-view geometry (SVG user units)
const LANE_W = 86
const GAP = 34
const X0 = 23
const DECK_Y = 70
const FOUL_Y = 600
const APPROACH_Y = 690
const RUN = FOUL_Y - DECK_Y
const laneLeft = (i: number) => X0 + GAP + i * (LANE_W + GAP)
const atV = (v: number) => FOUL_Y - v * RUN
const BOARDS = [3, 5, 7, 10, 13, 15, 17]

function LanePlan({ hot, onHover, onPick }: { hot: number | null; onHover: (i: number | null) => void; onPick: () => void }) {
  return (
    <svg className="lx-plan" viewBox="0 0 560 760" role="img" aria-labelledby="lx-plan-title">
      <title id="lx-plan-title">Plan view of BowlBox's four lanes, numbered 1 to 4</title>
      <defs>
        <linearGradient id="lx-wood" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#b97a42" />
          <stop offset="0.2" stopColor="#c98b4f" />
          <stop offset="0.24" stopColor="#d9a76a" />
          <stop offset="0.7" stopColor="#d7a466" />
          <stop offset="0.74" stopColor="#c4864c" />
          <stop offset="1" stopColor="#b47640" />
        </linearGradient>
        <linearGradient id="lx-lane-glow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffb627" stopOpacity="0.55" />
          <stop offset="1" stopColor="#ff6b35" stopOpacity="0.15" />
        </linearGradient>
        <pattern id="lx-boards" width={LANE_W / 20} height="10" patternUnits="userSpaceOnUse">
          <rect width="0.6" height="10" fill="rgba(70,38,14,0.32)" />
        </pattern>
        <radialGradient id="lx-deck-light" cx="0.5" cy="0" r="0.9">
          <stop offset="0" stopColor="#fff1dc" stopOpacity="0.5" />
          <stop offset="1" stopColor="#fff1dc" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect x="0" y="0" width="560" height="760" rx="18" fill="#0c0f16" />
      <rect x={X0} y={DECK_Y - 34} width={560 - X0 * 2} height="34" fill="#050608" />
      <rect x={X0} y={FOUL_Y} width={560 - X0 * 2} height={APPROACH_Y - FOUL_Y} fill="#151821" />

      {[0, 1, 2, 3].map((i) => {
        const x = laneLeft(i)
        const cx = x + LANE_W / 2
        const isHot = hot === i
        return (
          <g
            key={i}
            className={`lx-plan__lane${isHot ? ' is-hot' : ''}`}
            onMouseEnter={() => onHover(i)}
            onMouseLeave={() => onHover(null)}
            onClick={onPick}
          >
            <rect x={x - 9} y={DECK_Y} width="9" height={RUN} fill="#1b1e26" />
            <rect x={x + LANE_W} y={DECK_Y} width="9" height={RUN} fill="#1b1e26" />
            <rect x={x} y={DECK_Y} width={LANE_W} height={RUN} fill="url(#lx-wood)" />
            <rect x={x} y={DECK_Y} width={LANE_W} height={RUN} fill="url(#lx-boards)" />
            <rect x={x} y={DECK_Y} width={LANE_W} height="120" fill="url(#lx-deck-light)" />
            <rect className="lx-plan__glow" x={x} y={DECK_Y} width={LANE_W} height={RUN} fill="url(#lx-lane-glow)" />
            <rect x={x} y={FOUL_Y} width={LANE_W} height={APPROACH_Y - FOUL_Y} fill="#c08249" opacity="0.92" />
            <rect x={x} y={FOUL_Y} width={LANE_W} height={APPROACH_Y - FOUL_Y} fill="url(#lx-boards)" />
            <rect x={x} y={FOUL_Y - 1.5} width={LANE_W} height="3" fill="#141414" />

            {BOARDS.map((b) => {
              const bx = x + ((b + 0.5) / 20) * LANE_W
              const tip = atV(0.255 + (10 - Math.abs(b - 10)) * 0.0045 + 0.03)
              return (
                <g key={b} fill="#3b2312">
                  <path d={`M${bx} ${tip} l-3.2 9 h6.4 z`} />
                  <circle cx={bx} cy={atV(0.11)} r="1.6" />
                  <circle cx={bx} cy={FOUL_Y + 28} r="1.6" />
                  <circle cx={bx} cy={FOUL_Y + 62} r="1.6" />
                </g>
              )
            })}

            {[0, 1, 2, 3].map((row) =>
              Array.from({ length: row + 1 }, (_, k) => (
                <circle
                  key={`${row}-${k}`}
                  className="lx-plan__pin"
                  cx={cx + (k - row / 2) * ((0.3 / 1.05) * LANE_W)}
                  cy={atV(0.88 + row * 0.0173)}
                  r="4.6"
                />
              )),
            )}

            <text className="lx-plan__num" x={cx} y="738" textAnchor="middle">
              {pad(i + 1)}
            </text>
          </g>
        )
      })}

      <g className="lx-plan__dims" aria-hidden="true">
        <line x1={X0} y1="22" x2={560 - X0} y2="22" />
        <line x1={X0} y1="16" x2={X0} y2="28" />
        <line x1={560 - X0} y1="16" x2={560 - X0} y2="28" />
        <text x="280" y="16" textAnchor="middle">
          FOUR LANES · ONE HALL
        </text>
      </g>
    </svg>
  )
}

export function LanesSection() {
  const [hot, setHot] = useState<number | null>(null)
  const navigate = useNavigate()
  const shown = hot ?? 2

  return (
    <section id="lanes" className="lx-section lx-lanes" aria-labelledby="lx-lanes-title">
      <div className="lx-wrap lx-lanes__grid">
        <div className="lx-lanes__intro">
          <p className="lx-kicker" data-reveal>
            <span>§ 01</span> The lanes
          </p>
          <h2 id="lx-lanes-title" className="lx-display" data-reveal>
            Four lanes.{' '}
            <em>One hall.</em>
          </h2>
          <p className="lx-lede" data-reveal>
            No sprawling alley, no guessing which lane is free. BowlBox keeps it to {spell(venueFacts.laneCount)} lanes, and every
            booking is a specific lane for your group alone.
          </p>

          <dl className="lx-specs" data-reveal>
            <div>
              <dt>Lanes</dt>
              <dd>
                {pad(venueFacts.laneNumbers[0])}–{pad(venueFacts.laneNumbers[venueFacts.laneNumbers.length - 1])}
              </dd>
            </div>
            <div>
              <dt>Bowlers per lane</dt>
              <dd>Up to {venueFacts.maxBowlers}</dd>
            </div>
            <div>
              <dt>Session</dt>
              <dd>{venueFacts.playMinutes} min of play</dd>
            </div>
            <div>
              <dt>Reset</dt>
              <dd>{venueFacts.resetMinutes} min between groups</dd>
            </div>
            <div>
              <dt>Book ahead</dt>
              <dd>Up to {venueFacts.bookingWindowDays} days</dd>
            </div>
          </dl>

          <div className="lx-lanes__picker" data-reveal>
            <p className="lx-lanes__picker-label">Pick a lane to start booking</p>
            <ul>
              {venueFacts.laneNumbers.map((number, i) => (
                <li key={number}>
                  <Link
                    to="/book"
                    className={`lx-lane-chip${shown === i ? ' is-hot' : ''}`}
                    onMouseEnter={() => setHot(i)}
                    onMouseLeave={() => setHot(null)}
                    onFocus={() => setHot(i)}
                    onBlur={() => setHot(null)}
                    aria-label={`Book Lane ${number}`}
                  >
                    <span>Lane</span>
                    <strong>{pad(number)}</strong>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="lx-lanes__caption">
              Lane {pad(shown + 1)}: you'll confirm it on the next screen, with your date and start time.
            </p>
          </div>
        </div>

        <figure className="lx-lanes__plan" data-reveal>
          <LanePlan hot={shown} onHover={setHot} onPick={() => navigate('/book')} />
          <figcaption>
            <span>Plan view</span> Lanes 01–04, pin deck to approach
          </figcaption>
        </figure>
      </div>
    </section>
  )
}
