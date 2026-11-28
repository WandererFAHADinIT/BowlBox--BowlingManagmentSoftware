import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { CAMERA_KEYS, JOURNEY_SCENES, JOURNEY_WEIGHT } from '../journeyScenes.ts'
import { buildCameraTimeline } from '../scrollMath.ts'
import { buildPath } from './BowlBoxWorld.ts'

/**
 * Samples the real camera flight against steady scrolling and measures how
 * abruptly its speed can change between neighbouring samples. A jump here is
 * exactly what reads as a "snap" or stutter on screen.
 */
function speedProfile(portrait: boolean, samples = 2400) {
  const timeline = buildCameraTimeline(JOURNEY_SCENES)
  const path = buildPath(CAMERA_KEYS, portrait)
  const point = new THREE.Vector3()
  const previous = new THREE.Vector3()
  const speeds: number[] = []
  for (let k = 0; k <= samples; k += 1) {
    const s = timeline((k / samples) * JOURNEY_WEIGHT)
    path.pos.getPointAt(Math.min(1, Math.max(0, path.posU(s))), point)
    if (k > 0) speeds.push(point.distanceTo(previous))
    previous.copy(point)
  }
  return speeds
}

function worstSpeedJump(speeds: number[]) {
  const peak = Math.max(...speeds)
  let worst = 0
  for (let k = 1; k < speeds.length; k += 1) {
    // Relative to the fastest the camera ever moves, so near-stationary
    // dwell/hold sections don't inflate the ratio.
    worst = Math.max(worst, Math.abs(speeds[k] - speeds[k - 1]) / peak)
  }
  return worst
}

describe('camera flight smoothness', () => {
  it('reaches every scene keyframe exactly at its seam', () => {
    const timeline = buildCameraTimeline(JOURNEY_SCENES)
    let cursor = 0
    for (const scene of JOURNEY_SCENES) {
      expect(timeline(cursor)).toBeCloseTo(scene.keys[0], 6)
      cursor += scene.weight
    }
    expect(timeline(JOURNEY_WEIGHT)).toBeCloseTo(CAMERA_KEYS.length - 1, 6)
  })

  it('never moves backwards while scrolling forwards', () => {
    const timeline = buildCameraTimeline(JOURNEY_SCENES)
    let last = -Infinity
    for (let u = 0; u <= JOURNEY_WEIGHT; u += JOURNEY_WEIGHT / 3000) {
      const s = timeline(u)
      expect(s).toBeGreaterThanOrEqual(last - 1e-9)
      last = s
    }
  })

  it.each([
    ['desktop', false],
    ['portrait', true],
  ])('has no abrupt speed changes on the %s path', (_, portrait) => {
    // Velocity is continuous: between two adjacent samples (1/2400 of the
    // journey) speed changes by well under 5% of the peak speed.
    expect(worstSpeedJump(speedProfile(portrait))).toBeLessThan(0.05)
  })
})
