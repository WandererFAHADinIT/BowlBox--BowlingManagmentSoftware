import type { SceneTiming } from './scrollMath.ts'

type Vec3 = readonly [number, number, number]

/**
 * One camera keyframe of the continuous flight. `portrait` overrides the
 * framing on tall (phone) viewports so the mobile shot is composed, not cropped.
 */
export interface CameraKey {
  pos: Vec3
  target: Vec3
  fov: number
  portrait?: { pos?: Vec3; target?: Vec3; fov?: number }
}

/**
 * The whole film is a single forward take (lets-scroll "architecture A"):
 * each scene owns a run of keyframes and hands its last keyframe to the next
 * scene, so every seam is position-continuous and the camera never rewinds.
 *
 * World units are roughly metres. The hall's glass front sits at z = 6, the
 * foul line at z = 0 and the head pins at z ≈ -13. Lanes 1–4 are centred at
 * x = -3, -1, 1, 3.
 */
export const CAMERA_KEYS: readonly CameraKey[] = [
  // 0 · Arrival — the cut-away model floating in the night
  {
    pos: [-23, 15.5, 27],
    target: [-4.7, 0.4, -9.6],
    fov: 32,
    portrait: { pos: [-19, 27, 34], target: [-1.5, -5.5, -5.5], fov: 47 },
  },
  // 1 · settling toward the façade
  {
    pos: [-13, 7, 22],
    target: [-3.6, 2.2, -1.5],
    fov: 31,
    portrait: { pos: [-8, 8, 23], target: [0, 2.2, 3], fov: 46 },
  },
  // 2 · eye level with the halo-lit sign and the doors
  {
    pos: [-4.4, 2.4, 17],
    target: [-1.6, 2.9, 6],
    fov: 36,
    portrait: { pos: [-1.2, 2.4, 17.5], target: [0, 3, 6], fov: 52 },
  },
  // 3 · walking up to the glass as the doors part
  { pos: [-0.5, 1.8, 10.5], target: [-0.2, 1.7, 0], fov: 40, portrait: { fov: 56 } },
  // 4 · through the threshold
  { pos: [0, 1.75, 4.6], target: [0, 1.1, -6], fov: 46, portrait: { fov: 62 } },
  // 5 · crane up — the four lanes revealed
  { pos: [0, 2.85, 3.4], target: [0, 0.55, -9.5], fov: 44, portrait: { pos: [0, 3.2, 4], fov: 64 } },
  // 6 · lateral track along the side aisle
  { pos: [-6, 2.3, 1.2], target: [0.6, 0.4, -8], fov: 42, portrait: { pos: [-5.4, 2.6, 2.2], fov: 60 } },
  // 7 · beside lane 3, the ball at the line
  { pos: [2.65, 0.95, 2.5], target: [1, 0.3, -6], fov: 40, portrait: { pos: [2.2, 1.1, 3], fov: 58 } },
  // 8 · low and trailing the ball down the boards
  { pos: [1, 0.5, -2.4], target: [1, 0.22, -13], fov: 38, portrait: { fov: 56 } },
  // 9 · the pin deck at impact
  { pos: [1.05, 1.25, -10.5], target: [1.0, 0.2, -14.3], fov: 42, portrait: { pos: [1.05, 1.45, -10.1], fov: 58 } },
  // 10 · rising over the deck
  { pos: [1, 2.9, -8.6], target: [0.4, 0.3, -14], fov: 42, portrait: { fov: 60 } },
  // 11 · the plan view — four lanes, pick yours
  {
    pos: [-5.2, 25, -6.2],
    target: [-5.2, 0, -7.1],
    fov: 47,
    portrait: { pos: [0, 27, -5.4], target: [0, 0, -6.4], fov: 64 },
  },
]

export interface JourneyCta {
  label: string
  /** Router path (e.g. /book) or in-page action. */
  to?: string
  action?: 'next' | 'skip'
}

export interface JourneyScene extends SceneTiming {
  id: string
  /** Short label for the chapter rail. */
  label: string
  /** First and last camera keyframe this scene flies between. */
  keys: readonly [number, number]
  /** Where the copy block sits over the shot. */
  placement: 'hero' | 'left' | 'right' | 'low-left'
  eyebrow: string
  title: readonly string[]
  /** Index into `title` rendered in the serif italic accent face. */
  accentLine?: number
  body?: string
  tags?: readonly string[]
  primary?: JourneyCta
  secondary?: JourneyCta
  /** Poster still used for reduced motion / no WebGL. */
  poster: string
}

export const JOURNEY_SCENES: readonly JourneyScene[] = [
  {
    id: 'arrival',
    label: 'Arrival',
    keys: [0, 2],
    weight: 1.15,
    linger: 0.3,
    placement: 'hero',
    eyebrow: 'BowlBox · Karachi',
    title: ['Bowl', 'different.'],
    accentLine: 1,
    body: 'Four lanes, warm light and polished wood. Your next great game starts here.',
    primary: { label: 'Book your lane', to: '/book' },
    secondary: { label: 'Explore BowlBox', action: 'next' },
    poster: '/landing/scene-arrival.webp',
  },
  {
    id: 'entrance',
    label: 'Entrance',
    keys: [2, 4],
    weight: 0.95,
    linger: 0.25,
    placement: 'left',
    eyebrow: 'Chapter 02 — The threshold',
    title: ['Leave the night', 'at the door.'],
    accentLine: 1,
    body: 'Step through the glass and the hall opens up ahead of you — four lanes, lit and waiting.',
    poster: '/landing/scene-entrance.webp',
  },
  {
    id: 'hall',
    label: 'The Hall',
    keys: [4, 6],
    weight: 1.1,
    linger: 0.38,
    placement: 'right',
    eyebrow: 'Chapter 03 — The hall',
    title: ['Four lanes.', 'Nothing extra.'],
    accentLine: 1,
    body: 'BowlBox is deliberately small. Lanes 1 to 4, each one booked by a single group, so the lane you reserve is the lane you play.',
    tags: ['Lanes 01–04', 'Up to 6 bowlers a lane'],
    poster: '/landing/scene-hall.webp',
  },
  {
    id: 'game',
    label: 'The Game',
    keys: [6, 10],
    weight: 1.65,
    linger: 0,
    placement: 'low-left',
    eyebrow: 'Chapter 04 — The game',
    title: ['Thirty minutes.', 'Every frame counts.'],
    accentLine: 1,
    body: 'Each session is 30 minutes of play on your own lane, then a 5-minute reset so the next group starts on fresh boards.',
    tags: ['30-min sessions', '5-min reset', 'Shoes, sizes 6–13'],
    poster: '/landing/scene-game.webp',
  },
  {
    id: 'your-lane',
    label: 'Your Lane',
    keys: [10, 11],
    weight: 1.05,
    settle: 0.72,
    placement: 'left',
    eyebrow: 'Chapter 05 — Your lane',
    title: ['Pick a lane.', 'It’s yours.'],
    accentLine: 1,
    body: 'Choose a date, a start time and one of four lanes. We hold it for 10 minutes while you check out.',
    primary: { label: 'Book your lane', to: '/book' },
    secondary: { label: 'Skip to the details', action: 'skip' },
    poster: '/landing/scene-your-lane.webp',
  },
]

/** Total scroll length of the journey in viewport heights (excluding the release). */
export const JOURNEY_WEIGHT = JOURNEY_SCENES.reduce((sum, scene) => sum + scene.weight, 0)
