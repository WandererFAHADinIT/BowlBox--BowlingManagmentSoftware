/**
 * Scroll → time maths for the cinematic journey.
 *
 * Ported from the lets-scroll scrub engine: scroll position only ever drives
 * *time* (here, the camera's position along its keyframed flight), so scrolling
 * backwards plays every move in reverse for free.
 */

export const clamp = (x: number, min = 0, max = 1) => Math.min(max, Math.max(min, x))

/** Smoothstep on [0, 1]. */
export const smooth = (x: number) => {
  const t = clamp(x)
  return t * t * (3 - 2 * t)
}

/**
 * Per-scene dwell: a monotone remap so the camera settles mid-scene (exactly
 * where the copy is fully visible) and moves quicker near the seams.
 * L = 0 is linear, L = 1 is a full mid-scene pause. f(0) = 0 and f(1) = 1, so
 * the frames at each seam are untouched.
 */
export const lingerEase = (x: number, linger: number) => {
  const L = clamp(linger)
  const c = clamp(x) - 0.5
  return (1 - L) * clamp(x) + L * (4 * c * c * c + 0.5)
}

export interface SceneTiming {
  /** Viewport-heights of scroll this scene occupies. */
  weight: number
  /** 0..0.6 — how strongly the camera settles mid-scene. */
  linger?: number
  /**
   * 0..1 — fraction of the scene after which the camera has arrived and holds.
   * Used for the final scene so its call-to-action rests on a still frame.
   */
  settle?: number
}

export interface SceneSpan {
  start: number
  end: number
}

/** Lays scenes end to end. Units are whatever `unit` is (usually px per vh). */
export function layoutScenes(scenes: readonly SceneTiming[], unit: number, offset = 0): SceneSpan[] {
  let cursor = 0
  return scenes.map((scene) => {
    const start = offset + cursor * unit
    cursor += scene.weight
    return { start, end: offset + cursor * unit }
  })
}

/** Progress of `y` through a span, clamped to [0, 1]. */
export const spanProgress = (y: number, span: SceneSpan) =>
  clamp((y - span.start) / Math.max(1, span.end - span.start))

/** Index of the scene that owns scroll position `y`. */
export function activeSceneIndex(y: number, spans: readonly SceneSpan[]): number {
  let index = 0
  for (let i = 0; i < spans.length; i += 1) {
    if (y >= spans[i].start) index = i
  }
  return index
}

/** Camera-time remap for one scene (linger + settle), always f(0)=0, f(1)=1. */
export function sceneTime(progress: number, timing: SceneTiming): number {
  let t = clamp(progress)
  if (timing.settle && timing.settle > 0 && timing.settle < 1) {
    t = smooth(clamp(t / timing.settle))
  }
  return timing.linger ? lingerEase(t, timing.linger) : t
}

/**
 * Copy visibility for scene `index` of `count`.
 *
 * - The first scene greets on landing (fully visible at the top) and fades out
 *   only once its own camera move is well underway.
 * - Middle scenes rise in, hold through the whole middle of their scene (where
 *   the camera lingers), and fade out just before the seam — never while their
 *   shot is still on screen.
 * - The last scene fades in and then holds its call-to-action until the
 *   journey ends and the page scrolls on.
 */
export function copyOpacity(index: number, count: number, progress: number, before: boolean, after: boolean): number {
  if (index === 0) return after ? 0 : smooth((0.78 - progress) / 0.3)
  if (index === count - 1) return before ? 0 : smooth(progress / 0.32)
  if (before || after) return 0
  return Math.min(smooth(progress / 0.2), smooth((1 - progress) / 0.18))
}

/**
 * Monotone piecewise-cubic interpolation (Fritsch–Carlson). C1-continuous,
 * never overshoots between control points, and flat where the data is flat —
 * the right tool for mapping scroll to camera time without speed jumps.
 */
export function monotoneCubic(xs: readonly number[], ys: readonly number[]): (x: number) => number {
  const n = xs.length
  if (n === 0) return () => 0
  if (n === 1) return () => ys[0]
  const dx: number[] = []
  const m: number[] = []
  for (let i = 0; i < n - 1; i += 1) {
    dx.push(xs[i + 1] - xs[i])
    m.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]))
  }
  const t: number[] = [m[0]]
  for (let i = 1; i < n - 1; i += 1) {
    if (m[i - 1] * m[i] <= 0) {
      t.push(0)
    } else {
      const common = dx[i - 1] + dx[i]
      t.push((3 * common) / ((common + dx[i]) / m[i - 1] + (common + dx[i - 1]) / m[i]))
    }
  }
  t.push(m[n - 2])

  return (x: number) => {
    if (x <= xs[0]) return ys[0]
    if (x >= xs[n - 1]) return ys[n - 1]
    let lo = 0
    let hi = n - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (xs[mid] <= x) lo = mid
      else hi = mid
    }
    const h = dx[lo]
    const s = (x - xs[lo]) / h
    const s2 = s * s
    const s3 = s2 * s
    return (
      (2 * s3 - 3 * s2 + 1) * ys[lo] +
      (s3 - 2 * s2 + s) * h * t[lo] +
      (-2 * s3 + 3 * s2) * ys[lo + 1] +
      (s3 - s2) * h * t[lo + 1]
    )
  }
}

interface TimelineScene extends SceneTiming {
  keys: readonly [number, number]
}

/**
 * One continuous scroll → camera-time curve for the whole journey.
 *
 * Each scene contributes control points: its seams, an optional slow "dwell"
 * around the middle (linger) where only a small slice of the camera move
 * happens while the copy is fully visible, and an optional early arrival
 * (settle) that holds the final frame. Joining them with a single monotone
 * cubic keeps camera velocity continuous across scene seams.
 *
 * Input is scroll distance in viewport-heights from the start of the journey.
 */
export function buildCameraTimeline(scenes: readonly TimelineScene[]): (units: number) => number {
  const xs: number[] = []
  const ys: number[] = []
  const push = (x: number, y: number) => {
    if (xs.length && x <= xs[xs.length - 1] + 1e-6) return
    xs.push(x)
    ys.push(y)
  }
  let cursor = 0
  for (const scene of scenes) {
    const [k0, k1] = scene.keys
    const a = cursor
    const b = cursor + scene.weight
    push(a, k0)
    if (scene.linger && scene.linger > 0) {
      const mid = (a + b) / 2
      const halfDwell = (b - a) * Math.min(0.6, scene.linger) * 0.5
      const span = (k1 - k0) * 0.06
      push(mid - halfDwell, (k0 + k1) / 2 - span)
      push(mid + halfDwell, (k0 + k1) / 2 + span)
    }
    if (scene.settle && scene.settle > 0 && scene.settle < 1) {
      push(a + (b - a) * scene.settle, k1)
    }
    cursor = b
  }
  const last = scenes[scenes.length - 1]
  push(cursor, last ? last.keys[1] : 0)
  return monotoneCubic(xs, ys)
}

/**
 * Critically damped follow (the classic SmoothDamp). Unlike plain exponential
 * easing it starts and stops without a velocity jump, never overshoots, and is
 * frame-rate independent. `smoothTime` is roughly the lag in seconds.
 */
export function smoothDamp(
  current: number,
  target: number,
  velocity: { value: number },
  smoothTime: number,
  dt: number,
): number {
  const omega = 2 / Math.max(1e-4, smoothTime)
  const x = omega * dt
  const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x)
  const change = current - target
  const temp = (velocity.value + omega * change) * dt
  velocity.value = (velocity.value - omega * temp) * decay
  let next = target + (change + temp) * decay
  // Never overshoot the target.
  if (target - current > 0 === next > target) {
    next = target
    velocity.value = 0
  }
  return next
}
