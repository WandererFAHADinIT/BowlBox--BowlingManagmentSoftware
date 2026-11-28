import * as THREE from 'three'

/**
 * Procedural canvas textures for the BowlBox world. Everything is drawn at
 * runtime so the landing page ships no texture downloads at all.
 */

const DISPLAY_FONT = '"Barlow Condensed", "Arial Narrow", sans-serif'
const MONO_FONT = '"JetBrains Mono", ui-monospace, monospace'

/** Deterministic PRNG so textures (and the strike) look identical every visit. */
export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function canvas(width: number, height: number) {
  const el = document.createElement('canvas')
  el.width = width
  el.height = height
  const ctx = el.getContext('2d')
  if (!ctx) throw new Error('2D canvas unavailable')
  return { el, ctx }
}

function finish(el: HTMLCanvasElement, opts: { srgb?: boolean; repeat?: [number, number]; anisotropy?: number } = {}) {
  const texture = new THREE.CanvasTexture(el)
  if (opts.srgb !== false) texture.colorSpace = THREE.SRGBColorSpace
  if (opts.repeat) {
    texture.wrapS = THREE.RepeatWrapping
    texture.wrapT = THREE.RepeatWrapping
    texture.repeat.set(opts.repeat[0], opts.repeat[1])
  }
  texture.anisotropy = opts.anisotropy ?? 8
  texture.needsUpdate = true
  return texture
}

/**
 * Lane boards: maple at the approach end and the pin deck, a slightly paler
 * pine run in between, targeting dots and the seven arrows. v = 0 is the foul
 * line, v = 1 the pin deck.
 */
export function createLaneTexture(anisotropy: number) {
  const W = 256
  const H = 2048
  const { el, ctx } = canvas(W, H)
  const rand = mulberry32(7)
  const boards = 20
  const bw = W / boards

  for (let b = 0; b < boards; b += 1) {
    const tone = 0.9 + rand() * 0.16
    for (let y = 0; y < H; y += 4) {
      const v = 1 - y / H
      const pine = v > 0.27 && v < 0.78
      const base = pine ? [214, 164, 104] : [196, 136, 78]
      const n = 0.94 + Math.sin((y + b * 97) * 0.021) * 0.03 + rand() * 0.04
      const r = Math.min(255, base[0] * tone * n)
      const g = Math.min(255, base[1] * tone * n)
      const bl = Math.min(255, base[2] * tone * n)
      ctx.fillStyle = `rgb(${r | 0},${g | 0},${bl | 0})`
      ctx.fillRect(b * bw, y, bw, 4)
    }
    // grain streaks
    ctx.globalAlpha = 0.16
    for (let s = 0; s < 6; s += 1) {
      ctx.strokeStyle = rand() > 0.5 ? '#7a4a22' : '#f3c98f'
      ctx.lineWidth = 0.6
      ctx.beginPath()
      const x = b * bw + rand() * bw
      ctx.moveTo(x, 0)
      for (let y = 0; y <= H; y += 64) ctx.lineTo(x + Math.sin(y * 0.01 + s) * 1.2, y)
      ctx.stroke()
    }
    ctx.globalAlpha = 1
    // board seam
    ctx.fillStyle = 'rgba(60,32,12,0.35)'
    ctx.fillRect(b * bw, 0, 1, H)
  }

  // Targeting: dots, then the seven arrows ~15ft past the foul line.
  const ink = '#3b2312'
  ctx.fillStyle = ink
  const vy = (v: number) => H * (1 - v)
  for (const board of [3, 5, 7, 10, 13, 15, 17]) {
    ctx.beginPath()
    ctx.arc((board + 0.5) * bw, vy(0.11), 3, 0, Math.PI * 2)
    ctx.fill()
  }
  const arrowBoards = [3, 5, 7, 10, 13, 15, 17]
  arrowBoards.forEach((board) => {
    const centre = Math.abs(board - 10)
    const tip = 0.255 + (10 - centre) * 0.0045
    const x = (board + 0.5) * bw
    ctx.beginPath()
    ctx.moveTo(x, vy(tip + 0.03))
    ctx.lineTo(x - 4.5, vy(tip))
    ctx.lineTo(x + 4.5, vy(tip))
    ctx.closePath()
    ctx.fill()
  })
  // Pin spots on the deck
  ctx.fillStyle = 'rgba(40,22,10,0.55)'
  const spacing = (0.3 / 1.05) * W
  const rows = [0, 1, 2, 3]
  rows.forEach((row) => {
    for (let i = 0; i <= row; i += 1) {
      const x = W / 2 + (i - row / 2) * spacing
      const v = 0.885 + row * 0.0172
      ctx.beginPath()
      ctx.arc(x, vy(v), 3.2, 0, Math.PI * 2)
      ctx.fill()
    }
  })

  return finish(el, { anisotropy })
}

/** Approach boards with the three approach-dot rows. */
export function createApproachTexture(anisotropy: number) {
  const W = 256
  const H = 512
  const { el, ctx } = canvas(W, H)
  const rand = mulberry32(19)
  const boards = 20
  const bw = W / boards
  for (let b = 0; b < boards; b += 1) {
    const tone = 0.88 + rand() * 0.16
    ctx.fillStyle = `rgb(${(188 * tone) | 0},${(128 * tone) | 0},${(72 * tone) | 0})`
    ctx.fillRect(b * bw, 0, bw, H)
    ctx.fillStyle = 'rgba(60,32,12,0.35)'
    ctx.fillRect(b * bw, 0, 1, H)
  }
  ctx.fillStyle = '#3b2312'
  for (const y of [H * 0.25, H * 0.75]) {
    for (const board of [3, 5, 7, 10, 13, 15, 17]) {
      ctx.beginPath()
      ctx.arc((board + 0.5) * bw, y, 3, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  return finish(el, { anisotropy })
}

/**
 * Halo-lit architectural lettering: dark letters standing off the façade with
 * a warm light wash behind them. Bright pixels exceed the bloom threshold.
 */
export function createHaloSignTexture(text: string) {
  const W = 2048
  const H = 360
  const { el, ctx } = canvas(W, H)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `800 236px ${DISPLAY_FONT}`
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '34px'

  ctx.shadowColor = 'rgba(255, 176, 72, 1)'
  for (const blur of [90, 48, 18]) {
    ctx.shadowBlur = blur
    ctx.fillStyle = 'rgba(255, 190, 96, 0.9)'
    ctx.fillText(text, W / 2, H / 2 + 6)
  }
  ctx.shadowBlur = 0
  ctx.lineWidth = 5
  ctx.strokeStyle = 'rgba(255, 214, 150, 0.95)'
  ctx.strokeText(text, W / 2, H / 2 + 6)
  ctx.fillStyle = '#17120d'
  ctx.fillText(text, W / 2, H / 2 + 6)
  return finish(el, { anisotropy: 4 })
}

/** The masking unit above the pin decks — lane numbers over each lane. */
export function createMaskingTexture() {
  const W = 2048
  const H = 256
  const { el, ctx } = canvas(W, H)
  const grad = ctx.createLinearGradient(0, 0, 0, H)
  grad.addColorStop(0, '#11141c')
  grad.addColorStop(1, '#0b0d13')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = 'rgba(255, 182, 72, 0.9)'
  ctx.fillRect(0, H - 6, W, 3)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (let lane = 0; lane < 4; lane += 1) {
    const x = (W / 8) * (lane * 2 + 1)
    ctx.font = `800 150px ${DISPLAY_FONT}`
    ctx.shadowColor = 'rgba(255, 170, 60, 1)'
    ctx.shadowBlur = 40
    ctx.fillStyle = '#ffd28a'
    ctx.fillText(String(lane + 1).padStart(2, '0'), x, H / 2 - 6)
    ctx.shadowBlur = 0
    ctx.font = `500 22px ${MONO_FONT}`
    ctx.fillStyle = 'rgba(244, 241, 234, 0.45)'
    ctx.fillText('LANE', x - 120, H / 2 - 38)
  }
  return finish(el, { anisotropy: 4 })
}

/** Overhead scoring monitor face for a lane pair. */
export function createScoreScreenTexture(left: number, right: number) {
  const W = 768
  const H = 432
  const { el, ctx } = canvas(W, H)
  const grad = ctx.createLinearGradient(0, 0, W, H)
  grad.addColorStop(0, '#0d1524')
  grad.addColorStop(1, '#090d16')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, W, H)
  ctx.textBaseline = 'middle'
  const drawLane = (lane: number, y: number) => {
    ctx.fillStyle = '#ffb627'
    ctx.font = `800 54px ${DISPLAY_FONT}`
    ctx.textAlign = 'left'
    ctx.fillText(`LANE ${lane}`, 36, y)
    ctx.strokeStyle = 'rgba(244, 241, 234, 0.28)'
    ctx.lineWidth = 2
    const fx = 210
    const fw = (W - fx - 30) / 10
    for (let f = 0; f < 10; f += 1) {
      ctx.strokeRect(fx + f * fw, y - 44, fw, 88)
      ctx.beginPath()
      ctx.moveTo(fx + f * fw + fw * 0.55, y - 44)
      ctx.lineTo(fx + f * fw + fw * 0.55, y - 8)
      ctx.lineTo(fx + (f + 1) * fw, y - 8)
      ctx.stroke()
    }
  }
  drawLane(left, H * 0.3)
  drawLane(right, H * 0.72)
  ctx.fillStyle = 'rgba(255, 182, 39, 0.85)'
  ctx.fillRect(0, H - 8, W, 8)
  return finish(el, { anisotropy: 4 })
}

/** Small engraved plaque on the model's plinth. */
export function createPlaqueTexture() {
  const W = 1024
  const H = 96
  const { el, ctx } = canvas(W, H)
  ctx.fillStyle = '#171a22'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = 'rgba(244, 241, 234, 0.62)'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `500 34px ${MONO_FONT}`
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '10px'
  ctx.fillText('BOWLBOX — FOUR LANE HALL', W / 2, H / 2)
  return finish(el, { anisotropy: 4 })
}

/** Large-format stone paving for the forecourt. */
export function createPavingTexture(anisotropy: number) {
  const S = 512
  const { el, ctx } = canvas(S, S)
  const rand = mulberry32(3)
  for (let y = 0; y < 4; y += 1) {
    for (let x = 0; x < 2; x += 1) {
      const l = 22 + rand() * 6
      ctx.fillStyle = `rgb(${l},${l + 2},${l + 7})`
      ctx.fillRect(x * (S / 2), y * (S / 4), S / 2, S / 4)
    }
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.55)'
  ctx.lineWidth = 3
  for (let i = 0; i <= 4; i += 1) {
    ctx.beginPath()
    ctx.moveTo(0, (i * S) / 4)
    ctx.lineTo(S, (i * S) / 4)
    ctx.stroke()
  }
  for (let i = 0; i <= 2; i += 1) {
    ctx.beginPath()
    ctx.moveTo((i * S) / 2, 0)
    ctx.lineTo((i * S) / 2, S)
    ctx.stroke()
  }
  return finish(el, { repeat: [6, 3], anisotropy })
}

/** Vertical walnut slats for the hall's inner walls. */
export function createSlatTexture(anisotropy: number) {
  const W = 512
  const H = 256
  const { el, ctx } = canvas(W, H)
  ctx.fillStyle = '#07080b'
  ctx.fillRect(0, 0, W, H)
  const rand = mulberry32(11)
  const slats = 16
  const sw = W / slats
  for (let i = 0; i < slats; i += 1) {
    const t = 0.85 + rand() * 0.25
    ctx.fillStyle = `rgb(${(86 * t) | 0},${(54 * t) | 0},${(32 * t) | 0})`
    ctx.fillRect(i * sw + 3, 0, sw - 6, H)
  }
  return finish(el, { repeat: [10, 1], anisotropy })
}

/** Marbled reactive-resin swirl, greyscale so instance colours can tint it. */
export function createBallTexture() {
  const W = 512
  const H = 256
  const { el, ctx } = canvas(W, H)
  ctx.fillStyle = '#d9d9d9'
  ctx.fillRect(0, 0, W, H)
  const rand = mulberry32(42)
  for (let i = 0; i < 70; i += 1) {
    ctx.strokeStyle = rand() > 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(80,80,80,0.28)'
    ctx.lineWidth = 2 + rand() * 9
    ctx.beginPath()
    let x = rand() * W
    let y = rand() * H
    ctx.moveTo(x, y)
    for (let s = 0; s < 6; s += 1) {
      const cx = x + (rand() - 0.5) * 160
      const cy = y + (rand() - 0.5) * 90
      x += (rand() - 0.5) * 180
      y += (rand() - 0.5) * 80
      ctx.quadraticCurveTo(cx, cy, x, y)
    }
    ctx.stroke()
  }
  // finger holes + thumb hole
  ctx.fillStyle = '#121212'
  for (const [x, y, r] of [
    [W * 0.24, H * 0.44, 9],
    [W * 0.27, H * 0.44, 9],
    [W * 0.255, H * 0.6, 11],
  ] as const) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  return finish(el, { anisotropy: 4 })
}

/** Red neck stripes for the pins; v is mapped to pin height. */
export function createPinTexture() {
  const W = 8
  const H = 256
  const { el, ctx } = canvas(W, H)
  ctx.fillStyle = '#f5f2ec'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#b3261e'
  const band = (from: number, to: number) => ctx.fillRect(0, H * (1 - to), W, H * (to - from))
  band(0.635, 0.66)
  band(0.685, 0.71)
  return finish(el, { anisotropy: 1 })
}

/** Soft round sprite for floating dust motes. */
export function createMoteTexture() {
  const S = 64
  const { el, ctx } = canvas(S, S)
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.4, 'rgba(255,255,255,0.35)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, S, S)
  return finish(el, { anisotropy: 1 })
}

/** Waits (briefly) for the web fonts the canvas textures draw with. */
export async function waitForTextureFonts(timeoutMs = 1500): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts?.load) return
  const loads = Promise.all([
    document.fonts.load(`800 120px ${DISPLAY_FONT}`),
    document.fonts.load(`500 24px ${MONO_FONT}`),
  ]).then(() => undefined)
  const timeout = new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs))
  await Promise.race([loads, timeout]).catch(() => undefined)
}
