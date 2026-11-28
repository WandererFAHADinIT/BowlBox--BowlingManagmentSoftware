import { describe, expect, it } from 'vitest'

import { CAMERA_KEYS, JOURNEY_SCENES } from './journeyScenes.ts'
import { activeSceneIndex, copyOpacity, layoutScenes, lingerEase, sceneTime, spanProgress } from './scrollMath.ts'

describe('journey scroll maths', () => {
  it('linger never moves the seam frames', () => {
    for (const L of [0, 0.3, 0.6, 1]) {
      expect(lingerEase(0, L)).toBeCloseTo(0)
      expect(lingerEase(1, L)).toBeCloseTo(1)
    }
  })

  it('linger is monotonic, so scrolling back always rewinds', () => {
    let previous = -1
    for (let x = 0; x <= 1.0001; x += 0.01) {
      const value = lingerEase(x, 0.6)
      expect(value).toBeGreaterThanOrEqual(previous)
      previous = value
    }
  })

  it('settle makes the final scene arrive early and hold', () => {
    expect(sceneTime(0.72, { weight: 1, settle: 0.72 })).toBeCloseTo(1)
    expect(sceneTime(1, { weight: 1, settle: 0.72 })).toBeCloseTo(1)
  })

  it('lays scenes end to end and finds the active one', () => {
    const spans = layoutScenes([{ weight: 1 }, { weight: 2 }], 100, 50)
    expect(spans).toEqual([
      { start: 50, end: 150 },
      { start: 150, end: 350 },
    ])
    expect(activeSceneIndex(149, spans)).toBe(0)
    expect(activeSceneIndex(150, spans)).toBe(1)
    expect(spanProgress(250, spans[1])).toBeCloseTo(0.5)
  })

  it('keeps copy on screen for the whole middle of its scene', () => {
    const count = 5
    expect(copyOpacity(0, count, 0, false, false)).toBe(1)
    expect(copyOpacity(2, count, 0.5, false, false)).toBe(1)
    expect(copyOpacity(2, count, 0.25, false, false)).toBe(1)
    expect(copyOpacity(2, count, 0.8, false, false)).toBe(1)
    expect(copyOpacity(2, count, 0.5, true, false)).toBe(0)
    // the call to action holds once it arrives
    expect(copyOpacity(4, count, 1, false, false)).toBe(1)
  })

  it('chains scenes keyframe to keyframe with no gaps (one continuous take)', () => {
    JOURNEY_SCENES.forEach((scene, i) => {
      if (i > 0) expect(scene.keys[0]).toBe(JOURNEY_SCENES[i - 1].keys[1])
    })
    expect(JOURNEY_SCENES[0].keys[0]).toBe(0)
    expect(JOURNEY_SCENES[JOURNEY_SCENES.length - 1].keys[1]).toBe(CAMERA_KEYS.length - 1)
  })
})
