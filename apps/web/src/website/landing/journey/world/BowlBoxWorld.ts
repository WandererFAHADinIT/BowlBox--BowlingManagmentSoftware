import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'

import { CAMERA_KEYS, type CameraKey } from '../journeyScenes.ts'
import { monotoneCubic, smoothDamp } from '../scrollMath.ts'
import {
  createApproachTexture,
  createBallTexture,
  createHaloSignTexture,
  createLaneTexture,
  createMaskingTexture,
  createMoteTexture,
  createPavingTexture,
  createPinTexture,
  createPlaqueTexture,
  createScoreScreenTexture,
  createSlatTexture,
  mulberry32,
  waitForTextureFonts,
} from './textures.ts'

export type WorldQuality = 'high' | 'lite'

export interface WorldOptions {
  quality: WorldQuality
  /** Called once the first frame has actually been drawn. */
  onFirstFrame?: () => void
}

// ---------------------------------------------------------------------------
// Venue layout (world units ≈ metres)
// ---------------------------------------------------------------------------
const LANE_X = [-3, -1, 1, 3] as const
const LANE_W = 1.05
const LANE_LEN = 15
const HEAD_PIN_Z = -13.2
const PIN_ROW_DZ = 0.26
const PIN_DX = 0.3
const HALL_FRONT_Z = 6
const HALL_BACK_Z = -17.4
const WALL_H = 5.2
const BALL_R = 0.13
const STRIKE_LANE = 2 // lane 3
const BALL_REST_Z = 0.9

// Timeline on the camera parameter `s` (keyframe index space).
const DOOR_OPEN = [2.55, 3.45] as const
const ROLL = [7.0, 8.5] as const
const IMPACT = ROLL[1]

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const smooth = (x: number) => {
  const t = clamp(x)
  return t * t * (3 - 2 * t)
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const DEG = Math.PI / 180

/** HDR colour for self-lit strips (values > 1 feed the bloom). */
const hdr = (hex: string, power: number) => new THREE.Color(hex).multiplyScalar(power)

interface PinFlight {
  index: number
  /** Start position on the deck: x, z. */
  base: THREE.Vector2
  dir: THREE.Vector2
  distance: number
  delay: number
  hop: number
  spin: number
  tiltJitter: number
}

export interface CameraPath {
  pos: THREE.CatmullRomCurve3
  target: THREE.CatmullRomCurve3
  /** Keyframe time → arc-length fraction along each curve (C1, monotone). */
  posU: (s: number) => number
  targetU: (s: number) => number
  fov: (s: number) => number
}

/**
 * Arc-length fraction reached at every keyframe. Sampling the curve by index
 * makes speed jump wherever a short segment meets a long one; re-mapping
 * through arc length with a monotone cubic keeps the camera's speed continuous
 * through every keyframe while still hitting each keyframe exactly.
 */
function keyArcFractions(curve: THREE.CatmullRomCurve3, count: number): number[] {
  const perSegment = 160
  const steps = (count - 1) * perSegment
  curve.arcLengthDivisions = steps
  const previous = curve.getPoint(0)
  const current = new THREE.Vector3()
  const lengths = [0]
  let length = 0
  for (let k = 1; k <= steps; k += 1) {
    curve.getPoint(k / steps, current)
    length += current.distanceTo(previous)
    previous.copy(current)
    if (k % perSegment === 0) lengths.push(length)
  }
  return lengths.map((l) => (length > 0 ? l / length : 0))
}

export function buildPath(keys: readonly CameraKey[], portrait: boolean): CameraPath {
  const pick = (k: CameraKey) => (portrait && k.portrait ? { ...k, ...k.portrait } : k)
  const pos = new THREE.CatmullRomCurve3(
    keys.map((k) => new THREE.Vector3(...(pick(k).pos ?? k.pos))),
    false,
    'centripetal',
  )
  const target = new THREE.CatmullRomCurve3(
    keys.map((k) => new THREE.Vector3(...(pick(k).target ?? k.target))),
    false,
    'centripetal',
  )
  const index = keys.map((_, i) => i)
  return {
    pos,
    target,
    posU: monotoneCubic(index, keyArcFractions(pos, keys.length)),
    targetU: monotoneCubic(index, keyArcFractions(target, keys.length)),
    fov: monotoneCubic(
      index,
      keys.map((k) => pick(k).fov ?? k.fov),
    ),
  }
}

export class BowlBoxWorld {
  private readonly host: HTMLElement
  private readonly quality: WorldQuality
  private readonly onFirstFrame?: () => void

  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(36, 1, 0.05, 140)
  private composer: EffectComposer | null = null
  private bloom: UnrealBloomPass | null = null

  private readonly desktopPath = buildPath(CAMERA_KEYS, false)
  private readonly portraitPath = buildPath(CAMERA_KEYS, true)
  private readonly lastKey = CAMERA_KEYS.length - 1

  private readonly textures: THREE.Texture[] = []

  private targetS = 0
  private currentS = 0
  private readonly sVelocity = { value: 0 }
  private readonly pointer = { x: 0, y: 0, tx: 0, ty: 0 }
  private width = 1
  private height = 1
  private dpr = 1
  private dprCap = 1.75
  private rafId = 0
  private running = false
  private inView = true
  private pageVisible = true
  private disposed = false
  private firstFrameSent = false
  private elapsed = 0
  private lastTime = 0
  private frameCounter = 0
  private slowFrames = 0
  private sampledFrames = 0

  // animated props
  private doorLeft!: THREE.Group
  private doorRight!: THREE.Group
  private heroBall!: THREE.Mesh
  private pins!: THREE.InstancedMesh
  private readonly pinFlights: PinFlight[] = []
  private readonly pinBaseMatrices: THREE.Matrix4[] = []
  private strikeLight: THREE.SpotLight | null = null
  private strikeLightBase = 0
  private maskMaterial!: THREE.MeshBasicMaterial
  private ceilingMaterial!: THREE.MeshBasicMaterial
  private readonly ceilingColor = new THREE.Color('#ffc47a')
  private motes: THREE.Points | null = null

  private readonly resizeObserver: ResizeObserver | null
  private readonly intersectionObserver: IntersectionObserver | null

  // scratch objects
  private readonly v1 = new THREE.Vector3()
  private readonly v2 = new THREE.Vector3()
  private readonly v3 = new THREE.Vector3()
  private readonly q1 = new THREE.Quaternion()
  private readonly q2 = new THREE.Quaternion()
  private readonly m1 = new THREE.Matrix4()
  private readonly up = new THREE.Vector3(0, 1, 0)

  /** Builds the world once the canvas fonts are ready. */
  static async create(host: HTMLElement, options: WorldOptions): Promise<BowlBoxWorld> {
    await waitForTextureFonts()
    return new BowlBoxWorld(host, options)
  }

  private constructor(host: HTMLElement, options: WorldOptions) {
    this.host = host
    this.quality = options.quality
    this.onFirstFrame = options.onFirstFrame

    const high = this.quality === 'high'
    this.dprCap = high ? 1.75 : 1.5
    this.renderer = new THREE.WebGLRenderer({
      antialias: false, // the composer's multisampled target does the anti-aliasing
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.0
    this.renderer.shadowMap.enabled = high
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.domElement.className = 'lj-canvas'
    this.renderer.domElement.setAttribute('aria-hidden', 'true')
    host.appendChild(this.renderer.domElement)

    this.scene.background = new THREE.Color('#080b12')
    this.scene.fog = new THREE.FogExp2('#080b12', 0.0125)

    this.buildEnvironment()
    this.buildWorld()
    this.buildPostProcessing()
    this.measure()

    this.resizeObserver =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            this.measure()
          })
    this.resizeObserver?.observe(host)

    this.intersectionObserver =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            (entries) => {
              for (const entry of entries) this.inView = entry.isIntersecting
              this.syncLoop()
            },
            { threshold: 0 },
          )
    this.intersectionObserver?.observe(host)

    document.addEventListener('visibilitychange', this.onVisibility)
    this.syncLoop()
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /** Camera time in keyframe space: 0 = arrival … CAMERA_KEYS.length - 1. */
  setProgress(s: number) {
    this.targetS = clamp(s, 0, this.lastKey)
  }

  /** Jump without easing (used when restoring a deep scroll position). */
  snapTo(s: number) {
    this.targetS = clamp(s, 0, this.lastKey)
    this.currentS = this.targetS
    this.sVelocity.value = 0
  }

  /** Normalised pointer, -1..1 on both axes. */
  setPointer(nx: number, ny: number) {
    this.pointer.tx = clamp(nx, -1, 1)
    this.pointer.ty = clamp(ny, -1, 1)
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.running = false
    cancelAnimationFrame(this.rafId)
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.resizeObserver?.disconnect()
    this.intersectionObserver?.disconnect()

    const materials = new Set<THREE.Material>()
    this.scene.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (mesh.geometry) mesh.geometry.dispose()
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined
      if (Array.isArray(material)) material.forEach((m) => materials.add(m))
      else if (material) materials.add(material)
      if (object instanceof THREE.SpotLight || object instanceof THREE.DirectionalLight) {
        object.shadow.map?.dispose()
      }
    })
    materials.forEach((m) => m.dispose())
    this.textures.forEach((t) => t.dispose())
    this.scene.environment?.dispose()
    this.bloom?.dispose()
    this.composer?.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }

  // -------------------------------------------------------------------------
  // Loop
  // -------------------------------------------------------------------------

  private readonly onVisibility = () => {
    this.pageVisible = document.visibilityState !== 'hidden'
    this.syncLoop()
  }

  private syncLoop() {
    const shouldRun = !this.disposed && this.inView && this.pageVisible
    if (shouldRun && !this.running) {
      this.running = true
      this.lastTime = performance.now()
      this.rafId = requestAnimationFrame(this.tick)
    } else if (!shouldRun && this.running) {
      this.running = false
      cancelAnimationFrame(this.rafId)
    }
  }

  private readonly tick = (now: number) => {
    if (!this.running) return
    this.rafId = requestAnimationFrame(this.tick)

    const dt = Math.min(0.1, Math.max(0, (now - this.lastTime) / 1000))
    this.lastTime = now
    this.elapsed += dt

    // Critically damped follow: a short, responsive lag (~0.16s) that eases in
    // and out of every scroll gesture instead of jumping to full speed.
    const delta = this.targetS - this.currentS
    if (Math.abs(delta) < 1e-5 && Math.abs(this.sVelocity.value) < 1e-4) {
      this.currentS = this.targetS
      this.sVelocity.value = 0
    } else if (dt > 0) {
      this.currentS = smoothDamp(this.currentS, this.targetS, this.sVelocity, 0.16, dt)
    }
    this.pointer.x += (this.pointer.tx - this.pointer.x) * (1 - Math.exp(-dt * 3))
    this.pointer.y += (this.pointer.ty - this.pointer.y) * (1 - Math.exp(-dt * 3))

    // When nothing is travelling, a 30fps idle cadence keeps the ambient
    // drift alive at half the cost.
    const moving =
      Math.abs(delta) > 1e-3 ||
      Math.abs(this.sVelocity.value) > 1e-3 ||
      Math.abs(this.pointer.tx - this.pointer.x) > 1e-3
    this.frameCounter += 1
    if (!moving && this.firstFrameSent && this.frameCounter % 2 === 1) return

    this.updateCamera()
    this.updateProps()
    this.render()
    this.governPerformance(dt)

    if (!this.firstFrameSent) {
      this.firstFrameSent = true
      this.onFirstFrame?.()
    }
  }

  private render() {
    if (this.composer) this.composer.render()
    else this.renderer.render(this.scene, this.camera)
  }

  /** Steps quality down if the device can't keep up (never back up mid-visit). */
  private governPerformance(dt: number) {
    if (this.sampledFrames > 400) return
    this.sampledFrames += 1
    if (dt > 1 / 32) this.slowFrames += 1
    if (this.sampledFrames % 90 !== 0) return
    if (this.slowFrames > 45) {
      if (this.dpr > 1.01) {
        this.dprCap = Math.max(1, this.dpr - 0.35)
        this.dpr = this.dprCap
        this.applySize()
      } else if (this.bloom) {
        this.bloom.enabled = false
      } else if (this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.enabled = false
      }
    }
    this.slowFrames = 0
  }

  private measure() {
    const rect = this.host.getBoundingClientRect()
    const w = Math.max(1, Math.round(rect.width))
    const h = Math.max(1, Math.round(rect.height))
    if (w === this.width && h === this.height) return
    this.width = w
    this.height = h
    this.dpr = Math.min(window.devicePixelRatio || 1, this.dprCap)
    this.applySize()
  }

  private applySize() {
    this.camera.aspect = this.width / this.height
    this.camera.updateProjectionMatrix()
    this.renderer.setPixelRatio(this.dpr)
    this.renderer.setSize(this.width, this.height, false)
    if (this.composer) {
      this.composer.setPixelRatio(this.dpr)
      this.composer.setSize(this.width, this.height)
    }
  }

  // -------------------------------------------------------------------------
  // Camera
  // -------------------------------------------------------------------------

  private updateCamera() {
    const aspect = this.width / this.height
    const portrait = aspect < 0.9
    const path = portrait ? this.portraitPath : this.desktopPath
    const s = this.currentS

    path.pos.getPointAt(clamp(path.posU(s)), this.v1)
    path.target.getPointAt(clamp(path.targetU(s)), this.v2)

    let fov = path.fov(s)
    if (portrait) {
      // Portrait FOVs are authored for ~9:19.5; keep that horizontal coverage.
      const desktopFov = this.desktopPath.fov(s)
      fov = Math.max(desktopFov, (2 * Math.atan((Math.tan((fov * DEG) / 2) * 0.48) / aspect)) / DEG)
    } else if (aspect < 1.5) {
      fov = (2 * Math.atan((Math.tan((fov * DEG) / 2) * 1.5) / aspect)) / DEG
    }

    // Ambient life: a slow orbit on the establishing shot, a breath elsewhere.
    const establishing = 1 - smooth(s / 1.3)
    const t = this.elapsed
    const drift = 0.05 + establishing * 1.0
    this.v1.x += Math.sin(t * 0.19) * drift
    this.v1.y += Math.sin(t * 0.23 + 1.3) * drift * 0.35
    this.v1.z += Math.cos(t * 0.16) * drift * 0.6

    // Pointer parallax, stronger in the open air than in close quarters.
    const parallax = 0.08 + establishing * 0.9
    this.v3.subVectors(this.v2, this.v1).normalize().cross(this.up).normalize()
    this.v1.addScaledVector(this.v3, this.pointer.x * parallax)
    this.v1.y += this.pointer.y * parallax * 0.45

    this.camera.position.copy(this.v1)
    this.camera.lookAt(this.v2)
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = Math.min(80, fov)
      this.camera.updateProjectionMatrix()
    }
  }

  // -------------------------------------------------------------------------
  // Animated props, all driven by camera time so scrolling back rewinds them
  // -------------------------------------------------------------------------

  private updateProps() {
    const s = this.currentS

    const open = smooth((s - DOOR_OPEN[0]) / (DOOR_OPEN[1] - DOOR_OPEN[0]))
    this.doorLeft.position.x = -open * 1.12
    this.doorRight.position.x = open * 1.12

    // The ball: resting at the line, a gentle hook into the 1–3 pocket, into the pit.
    const laneX = LANE_X[STRIKE_LANE]
    const contactZ = HEAD_PIN_Z + 0.2
    const roll = clamp((s - ROLL[0]) / (ROLL[1] - ROLL[0]))
    const u = roll < 1 ? 1 - Math.pow(1 - roll, 1.12) : 1
    let bx = laneX + Math.sin(Math.PI * u) * 0.27 + 0.075 * u
    let bz = lerp(BALL_REST_Z, contactZ, u)
    let by = BALL_R + 0.09
    if (s > IMPACT) {
      const after = smooth((s - IMPACT) / 0.55)
      bz = lerp(contactZ, -15.9, after)
      bx += 0.05 * after
      by -= smooth((-15.05 - bz) / 0.6) * 0.62
    }
    this.heroBall.position.set(bx, by, bz)
    const travelled = BALL_REST_Z - bz
    this.heroBall.rotation.set(-travelled / BALL_R, travelled * 0.9, 0.35)

    // Pins on lane 3 scatter after impact; rewinding stands them back up.
    let dirty = false
    for (const flight of this.pinFlights) {
      const tau = clamp((s - IMPACT - flight.delay) / 0.95)
      if (tau <= 0) {
        this.pins.setMatrixAt(flight.index, this.pinBaseMatrices[flight.index])
        dirty = true
        continue
      }
      const travel = flight.distance * (1 - Math.pow(1 - tau, 2.4))
      let px = flight.base.x + flight.dir.x * travel
      let pz = flight.base.y + flight.dir.y * travel
      px = clamp(px, laneX - 0.9, laneX + 0.9)
      pz = Math.max(pz, -16.3)
      const tilt = smooth(tau / 0.32) * (Math.PI / 2) * flight.tiltJitter
      let py = Math.sin(Math.PI * Math.min(1, tau * 1.7)) * flight.hop + Math.sin(tilt) * 0.072
      py -= smooth((-15.05 - pz) / 0.5) * 0.6

      this.v3.set(flight.dir.y, 0, -flight.dir.x).normalize()
      this.q1.setFromAxisAngle(this.v3, -tilt)
      this.q2.setFromAxisAngle(this.up, flight.spin * tau)
      this.q1.multiply(this.q2)
      this.v1.set(px, py + 0.04, pz)
      this.v2.set(1, 1, 1)
      this.m1.compose(this.v1, this.q1, this.v2)
      this.pins.setMatrixAt(flight.index, this.m1)
      dirty = true
    }
    if (dirty) this.pins.instanceMatrix.needsUpdate = true

    if (this.strikeLight) {
      const flash = Math.max(0, 1 - Math.abs(s - IMPACT - 0.12) / 0.3)
      this.strikeLight.intensity = this.strikeLightBase * (1 + flash * 1.6)
    }

    // The plan view: lane numbers brighten as the booking scene settles.
    const plan = smooth((s - 10.2) / 0.7)
    this.maskMaterial.color.setScalar(1.25 + plan * 0.9)

    // The hall lights come up as you arrive, and dim again for the plan view
    // (the camera rises above them there).
    const lit = smooth((s - 2.2) / 1.3) * (1 - smooth((s - 10.05) / 0.55))
    this.ceilingMaterial.color.copy(this.ceilingColor).multiplyScalar(lerp(0.25, 0.04, plan) + lit * 2.35)

    if (this.motes) {
      this.motes.rotation.y = this.elapsed * 0.012
      this.motes.position.y = Math.sin(this.elapsed * 0.25) * 0.08
    }
  }

  // -------------------------------------------------------------------------
  // Construction
  // -------------------------------------------------------------------------

  private tex<T extends THREE.Texture>(texture: T): T {
    this.textures.push(texture)
    return texture
  }

  private buildEnvironment() {
    // A tiny warm "room" baked into a PMREM so lanes, balls and glass pick up
    // golden reflections without any HDR download.
    const envScene = new THREE.Scene()
    envScene.background = new THREE.Color('#06080d')
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(30, 12, 30),
      new THREE.MeshBasicMaterial({ color: '#0a0d14', side: THREE.BackSide }),
    )
    envScene.add(box)
    const strip = new THREE.BoxGeometry(0.5, 0.2, 26)
    const warm = new THREE.MeshBasicMaterial({ color: hdr('#ffb35c', 5) })
    for (const x of [-9, -4.5, 0, 4.5, 9]) {
      const m = new THREE.Mesh(strip, warm)
      m.position.set(x, 5.8, 0)
      envScene.add(m)
    }
    const cool = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 5),
      new THREE.MeshBasicMaterial({ color: hdr('#5d7bb0', 0.9), side: THREE.DoubleSide }),
    )
    cool.position.set(-14.5, 2, 0)
    cool.rotation.y = Math.PI / 2
    envScene.add(cool)
    const ember = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 2),
      new THREE.MeshBasicMaterial({ color: hdr('#ff7a35', 2.2), side: THREE.DoubleSide }),
    )
    ember.position.set(0, 1.2, -14.5)
    envScene.add(ember)

    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.scene.environment = pmrem.fromScene(envScene, 0.035).texture
    this.scene.environmentIntensity = 0.6
    pmrem.dispose()
    envScene.traverse((o) => {
      const mesh = o as THREE.Mesh
      mesh.geometry?.dispose()
      ;(mesh.material as THREE.Material | undefined)?.dispose()
    })
  }

  private buildPostProcessing() {
    // Bloom is what makes the halo sign and the light lines glow.
    const high = this.quality === 'high'
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: high ? 4 : 2,
    })
    const composer = new EffectComposer(this.renderer, target)
    composer.addPass(new RenderPass(this.scene, this.camera))
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), high ? 0.42 : 0.36, 0.5, 0.92)
    composer.addPass(bloom)
    composer.addPass(new OutputPass())
    this.composer = composer
    this.bloom = bloom
  }

  private buildWorld() {
    const high = this.quality === 'high'
    const anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
    const scene = this.scene

    // ---- Materials --------------------------------------------------------
    const plinthMat = new THREE.MeshStandardMaterial({ color: '#10131b', roughness: 0.86, metalness: 0.05 })
    const concreteMat = new THREE.MeshStandardMaterial({ color: '#1b1f29', roughness: 0.8, metalness: 0.04 })
    const cutMat = new THREE.MeshStandardMaterial({ color: '#4a4c52', roughness: 0.72 })
    const slatMat = new THREE.MeshStandardMaterial({
      map: this.tex(createSlatTexture(anisotropy)),
      roughness: 0.62,
    })
    const floorMat = new THREE.MeshStandardMaterial({ color: '#0e1118', roughness: 0.3, metalness: 0.12 })
    const laneMat = new THREE.MeshPhysicalMaterial({
      map: this.tex(createLaneTexture(anisotropy)),
      roughness: 0.34,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
    })
    const approachMat = new THREE.MeshPhysicalMaterial({
      map: this.tex(createApproachTexture(anisotropy)),
      roughness: 0.4,
      clearcoat: 0.8,
      clearcoatRoughness: 0.1,
    })
    const gutterMat = new THREE.MeshStandardMaterial({
      color: '#1a1d24',
      roughness: 0.28,
      metalness: 0.75,
      side: THREE.DoubleSide,
    })
    const cappingMat = new THREE.MeshPhysicalMaterial({
      color: '#0c0e13',
      roughness: 0.38,
      clearcoat: 0.8,
      clearcoatRoughness: 0.2,
    })
    const darkMat = new THREE.MeshStandardMaterial({ color: '#0b0d12', roughness: 0.7, metalness: 0.2 })
    const frameMat = new THREE.MeshStandardMaterial({ color: '#0a0c10', roughness: 0.32, metalness: 0.8 })
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#9fb3cc',
      transparent: true,
      opacity: 0.13,
      roughness: 0.03,
      metalness: 0,
      envMapIntensity: 2.4,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    const warmLightMat = new THREE.MeshBasicMaterial({ color: hdr('#ffc47a', 3) })
    const softLightMat = new THREE.MeshBasicMaterial({ color: hdr('#ffb35c', 1.7) })
    this.ceilingMaterial = new THREE.MeshBasicMaterial({ color: hdr('#ffc47a', 0.25) })
    const pinMat = new THREE.MeshPhysicalMaterial({
      map: this.tex(createPinTexture()),
      roughness: 0.3,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
    })
    const ballTex = this.tex(createBallTexture())
    const ballMat = new THREE.MeshPhysicalMaterial({
      map: ballTex,
      roughness: 0.22,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
    })
    const seatMat = new THREE.MeshStandardMaterial({ color: '#1a2336', roughness: 0.58 })
    const woodMat = new THREE.MeshStandardMaterial({ color: '#6b4426', roughness: 0.42 })
    const hoodMat = new THREE.MeshPhysicalMaterial({
      color: '#151922',
      roughness: 0.35,
      clearcoat: 0.6,
      metalness: 0.2,
    })
    const foliageMat = new THREE.MeshStandardMaterial({ color: '#524d46', roughness: 0.95, flatShading: true })
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#16161a', roughness: 0.9 })
    const pavingMat = new THREE.MeshStandardMaterial({
      map: this.tex(createPavingTexture(anisotropy)),
      roughness: 0.88,
    })
    const walkMat = new THREE.MeshStandardMaterial({ color: '#23262e', roughness: 0.7 })

    const add = (
      geometry: THREE.BufferGeometry,
      material: THREE.Material | THREE.Material[],
      x: number,
      y: number,
      z: number,
      opts: { cast?: boolean; receive?: boolean; parent?: THREE.Object3D } = {},
    ) => {
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.set(x, y, z)
      mesh.castShadow = Boolean(opts.cast) && high
      mesh.receiveShadow = Boolean(opts.receive) && high
      ;(opts.parent ?? scene).add(mesh)
      return mesh
    }

    // ---- The model's plinth and forecourt ----------------------------------
    add(new RoundedBoxGeometry(32, 1, 42, 3, 0.08), plinthMat, 0, -0.5, -3, { receive: true })
    const paving = add(new THREE.PlaneGeometry(31.6, 11.4), pavingMat, 0, 0.004, 12.2, { receive: true })
    paving.rotation.x = -Math.PI / 2
    add(new THREE.BoxGeometry(3.2, 0.02, 11.4), walkMat, 0, 0.012, 12.2, { receive: true })
    for (const x of [-1.62, 1.62]) {
      add(new THREE.BoxGeometry(0.035, 0.012, 11), softLightMat, x, 0.026, 12.2)
    }
    const plaque = add(
      new THREE.PlaneGeometry(5.6, 0.52),
      new THREE.MeshStandardMaterial({ map: this.tex(createPlaqueTexture()), roughness: 0.55 }),
      0,
      -0.5,
      18.012,
    )
    plaque.receiveShadow = false

    // bollards along the walk
    const bollardGeo = new THREE.CylinderGeometry(0.075, 0.085, 0.62, 16)
    const bollardCapGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.04, 16)
    for (const z of [9.2, 11.8, 14.4, 17]) {
      for (const x of [-2.25, 2.25]) {
        add(bollardGeo, frameMat, x, 0.31, z, { cast: true })
        add(bollardCapGeo, warmLightMat, x, 0.6, z)
      }
    }

    // planters and model trees
    const planterGeo = new RoundedBoxGeometry(3.6, 0.5, 1.3, 2, 0.06)
    for (const x of [-5.6, 5.6]) add(planterGeo, concreteMat, x, 0.25, 10.6, { cast: true, receive: true })
    const crownGeo = new THREE.IcosahedronGeometry(0.85, 1)
    const trunkGeo = new THREE.CylinderGeometry(0.05, 0.07, 1.6, 8)
    const trees: [number, number, number][] = [
      [-6.4, 10.6, 1],
      [-4.7, 10.6, 0.82],
      [4.9, 10.6, 0.9],
      [6.5, 10.6, 1.05],
      [-11.5, 13.5, 1.25],
      [-12.6, 3.5, 1.1],
      [11.8, 14.2, 1.15],
      [12.4, -2.5, 1.3],
      [-12.2, -9, 1.2],
      [12.1, -12.5, 1.05],
    ]
    for (const [x, z, s] of trees) {
      const base = x > -8 && x < 8 ? 0.5 : 0
      add(trunkGeo, trunkMat, x, base + 0.8 * s, z, { cast: true }).scale.setScalar(s)
      const crown = add(crownGeo, foliageMat, x, base + 1.9 * s, z, { cast: true })
      crown.scale.set(s, s * 1.15, s)
      crown.rotation.y = x
    }

    // ---- The hall's shell (a cut-away architectural model) ----------------
    const hallLen = HALL_FRONT_Z - HALL_BACK_Z
    const hallMidZ = (HALL_FRONT_Z + HALL_BACK_Z) / 2
    add(new THREE.BoxGeometry(16.3, 0.08, hallLen), floorMat, 0, 0.0, hallMidZ, { receive: true })

    // Box material order: +x, -x, +y, -y, +z, -z
    const leftWall = [slatMat, concreteMat, cutMat, concreteMat, concreteMat, concreteMat]
    const rightWall = [concreteMat, slatMat, cutMat, concreteMat, concreteMat, concreteMat]
    const backWall = [concreteMat, concreteMat, cutMat, concreteMat, slatMat, concreteMat]
    add(new THREE.BoxGeometry(0.3, WALL_H, hallLen), leftWall, -8, WALL_H / 2, hallMidZ, { cast: true, receive: true })
    add(new THREE.BoxGeometry(0.3, WALL_H, hallLen), rightWall, 8, WALL_H / 2, hallMidZ, { cast: true, receive: true })
    add(new THREE.BoxGeometry(16.3, WALL_H, 0.3), backWall, 0, WALL_H / 2, HALL_BACK_Z, { cast: true })

    // Vertical fins along both long façades
    const finGeo = new THREE.BoxGeometry(0.38, WALL_H - 0.3, 0.07)
    const finCount = 25
    const fins = new THREE.InstancedMesh(finGeo, frameMat, finCount * 2)
    let f = 0
    for (let i = 0; i < finCount; i += 1) {
      const z = HALL_FRONT_Z - 0.6 - i * 0.93
      for (const x of [-8.34, 8.34]) {
        this.m1.makeTranslation(x, (WALL_H - 0.3) / 2, z)
        fins.setMatrixAt(f, this.m1)
        f += 1
      }
    }
    fins.castShadow = high
    scene.add(fins)

    // Front: piers, fascia, glass, doors
    const front = [concreteMat, concreteMat, cutMat, concreteMat, concreteMat, concreteMat]
    add(new THREE.BoxGeometry(2.4, WALL_H, 0.42), front, -6.95, WALL_H / 2, HALL_FRONT_Z, { cast: true })
    add(new THREE.BoxGeometry(2.4, WALL_H, 0.42), front, 6.95, WALL_H / 2, HALL_FRONT_Z, { cast: true })
    add(new THREE.BoxGeometry(11.5, 1.3, 0.42), front, 0, 4.55, HALL_FRONT_Z, { cast: true })

    const sign = add(
      new THREE.PlaneGeometry(7.6, 1.34),
      new THREE.MeshBasicMaterial({
        map: this.tex(createHaloSignTexture('BOWLBOX')),
        transparent: true,
        color: new THREE.Color(1.9, 1.9, 1.9),
        depthWrite: false,
      }),
      0,
      4.55,
      HALL_FRONT_Z + 0.222,
    )
    sign.renderOrder = 2

    const glassY = 1.95
    for (const side of [-1, 1]) {
      const pane = add(new THREE.PlaneGeometry(4.65, 3.9), glassMat, side * 3.425, glassY, HALL_FRONT_Z + 0.02)
      pane.renderOrder = 3
      for (const x of [1.1, 2.26, 3.42, 4.58, 5.74]) {
        add(new THREE.BoxGeometry(0.06, 3.9, 0.09), frameMat, side * x, glassY, HALL_FRONT_Z + 0.02)
      }
    }
    const transom = add(new THREE.PlaneGeometry(2.2, 0.9), glassMat, 0, 3.45, HALL_FRONT_Z + 0.02)
    transom.renderOrder = 3
    add(new THREE.BoxGeometry(11.5, 0.07, 0.1), frameMat, 0, 3.0, HALL_FRONT_Z + 0.02)

    const makeDoor = (offset: number) => {
      const group = new THREE.Group()
      const leaf = new THREE.Mesh(new THREE.PlaneGeometry(1.08, 2.96), glassMat)
      leaf.position.set(offset, 1.48, 0)
      leaf.renderOrder = 3
      group.add(leaf)
      for (const dx of [-0.54, 0.54]) {
        const stile = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.96, 0.07), frameMat)
        stile.position.set(offset + dx, 1.48, 0)
        group.add(stile)
      }
      const pull = new THREE.Mesh(new THREE.BoxGeometry(0.025, 1.2, 0.05), frameMat)
      pull.position.set(offset - Math.sign(offset) * 0.42, 1.2, 0.05)
      group.add(pull)
      group.position.z = HALL_FRONT_Z + 0.07
      scene.add(group)
      return group
    }
    this.doorLeft = makeDoor(-0.55)
    this.doorRight = makeDoor(0.55)

    // Canopy with a warm underside
    add(new THREE.BoxGeometry(6.8, 0.14, 2.9), concreteMat, 0, 3.4, HALL_FRONT_Z + 1.62, { cast: true })
    add(new THREE.BoxGeometry(6.4, 0.02, 0.05), warmLightMat, 0, 3.32, HALL_FRONT_Z + 2.85)
    add(new THREE.BoxGeometry(6.4, 0.02, 0.05), softLightMat, 0, 3.32, HALL_FRONT_Z + 1.2)
    const canopySpot = new THREE.SpotLight('#ffb25e', 26, 9, 0.9, 0.75, 2)
    canopySpot.position.set(0, 3.25, HALL_FRONT_Z + 1.9)
    canopySpot.target.position.set(0, 0, HALL_FRONT_Z + 3.2)
    scene.add(canopySpot, canopySpot.target)
    // A low uplight washing the façade and the sign band.
    const facadeWash = new THREE.SpotLight('#ffcf9a', 60, 18, 0.62, 0.9, 2)
    facadeWash.position.set(0, 0.3, 13.5)
    facadeWash.target.position.set(0, 3.6, HALL_FRONT_Z)
    scene.add(facadeWash, facadeWash.target)

    // ---- Lighting ----------------------------------------------------------
    scene.add(new THREE.HemisphereLight('#2a3a5c', '#0b0806', 0.95))

    const moon = new THREE.DirectionalLight('#8aa6d6', 1.7)
    moon.position.set(-14, 22, 16)
    moon.target.position.set(0, 0, -3)
    moon.castShadow = high
    moon.shadow.mapSize.set(2048, 2048)
    moon.shadow.camera.left = -22
    moon.shadow.camera.right = 22
    moon.shadow.camera.top = 24
    moon.shadow.camera.bottom = -24
    moon.shadow.camera.near = 1
    moon.shadow.camera.far = 70
    moon.shadow.bias = -0.0006
    moon.shadow.normalBias = 0.03
    scene.add(moon, moon.target)

    const hallGlowA = new THREE.PointLight('#ffb36b', 11, 0, 2)
    hallGlowA.position.set(0, 4.1, 1.8)
    const hallGlowB = new THREE.PointLight('#ff9d52', 10, 0, 2)
    hallGlowB.position.set(0, 4.1, -6.5)
    scene.add(hallGlowA, hallGlowB)

    // ---- Lanes -------------------------------------------------------------
    const laneGeo = new THREE.PlaneGeometry(LANE_W, LANE_LEN)
    const laneBodyGeo = new THREE.BoxGeometry(LANE_W, 0.06, LANE_LEN)
    const approachGeo = new THREE.PlaneGeometry(1.62, 3.3)
    const gutterGeo = new THREE.CylinderGeometry(0.11, 0.11, LANE_LEN, 14, 1, true, -Math.PI / 2, Math.PI)
    const foulGeo = new THREE.PlaneGeometry(1.62, 0.035)
    const foulMat = new THREE.MeshBasicMaterial({ color: '#141414' })
    const laneTop = 0.098

    LANE_X.forEach((x) => {
      add(laneBodyGeo, cappingMat, x, 0.065, -LANE_LEN / 2)
      const lane = add(laneGeo, laneMat, x, laneTop, -LANE_LEN / 2, { receive: true })
      lane.rotation.x = -Math.PI / 2
      const approach = add(approachGeo, approachMat, x, laneTop - 0.002, 1.65, { receive: true })
      approach.rotation.x = -Math.PI / 2
      const foul = add(foulGeo, foulMat, x, laneTop + 0.001, -0.01)
      foul.rotation.x = -Math.PI / 2
      for (const side of [-1, 1]) {
        const gutter = add(gutterGeo, gutterMat, x + side * (LANE_W / 2 + 0.11), laneTop, -LANE_LEN / 2)
        gutter.rotation.x = Math.PI / 2
      }
    })

    // Capping between lanes, kickbacks at the deck, pit and pinsetters
    const cappingGeo = new THREE.BoxGeometry(0.42, 0.12, LANE_LEN + 0.2)
    const kickGeo = new THREE.BoxGeometry(0.42, 0.75, 3.8)
    for (const x of [-4, -2, 0, 2, 4]) {
      add(cappingGeo, cappingMat, x, 0.1, -LANE_LEN / 2)
      add(kickGeo, darkMat, x, 0.375, -14.1, { cast: true, receive: true })
    }
    add(new THREE.BoxGeometry(8.4, 0.04, 1.5), new THREE.MeshBasicMaterial({ color: '#030304' }), 0, 0.05, -15.8)
    const maskTex = this.tex(createMaskingTexture())
    this.maskMaterial = new THREE.MeshBasicMaterial({ map: maskTex, color: new THREE.Color(1.25, 1.25, 1.25) })
    add(
      new THREE.BoxGeometry(8.42, 1.1, 0.3),
      [darkMat, darkMat, darkMat, darkMat, this.maskMaterial, darkMat],
      0,
      2.2,
      -12.85,
      { cast: true },
    )
    add(new THREE.BoxGeometry(8.42, 0.03, 0.05), softLightMat, 0, 1.63, -12.68)
    add(new THREE.BoxGeometry(8.4, 2.6, 1.6), darkMat, 0, 1.3, -16.4)

    // Pin deck lighting — one spot per lane
    LANE_X.forEach((x, i) => {
      if (!high && i % 2 === 1) return
      const spot = new THREE.SpotLight('#fff1dc', high ? 30 : 54, 9, high ? 0.42 : 0.7, 0.65, 2)
      spot.position.set(high ? x : x + 1, 3.3, -11.3)
      spot.target.position.set(high ? x : x + 1, 0, -13.9)
      if (high && i === STRIKE_LANE) {
        spot.castShadow = true
        spot.shadow.mapSize.set(1024, 1024)
        spot.shadow.bias = -0.0005
        spot.shadow.camera.near = 0.5
        spot.shadow.camera.far = 8
      }
      if (i === STRIKE_LANE || (!high && i === 2)) {
        this.strikeLight = spot
        this.strikeLightBase = spot.intensity
      }
      scene.add(spot, spot.target)
    })

    // Linear light lines overhead, drawing the eye toward the pins
    const barGeo = new THREE.BoxGeometry(0.06, 0.04, 16.6)
    for (const x of [-4, -2, 0, 2, 4]) add(barGeo, this.ceilingMaterial, x, 4.7, -4.2)
    const crossGeo = new THREE.BoxGeometry(15.2, 0.04, 0.06)
    add(crossGeo, this.ceilingMaterial, 0, 4.7, 4.3)
    // floor washers along the side walls
    const washGeo = new THREE.BoxGeometry(0.04, 0.03, hallLen - 1)
    for (const x of [-7.8, 7.8]) add(washGeo, softLightMat, x, 0.06, hallMidZ)

    // ---- Pins (instanced) --------------------------------------------------
    const pinGeo = this.createPinGeometry()
    const pinCount = LANE_X.length * 10
    this.pins = new THREE.InstancedMesh(pinGeo, pinMat, pinCount)
    this.pins.castShadow = high
    this.pins.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    const rand = mulberry32(2026)
    let p = 0
    LANE_X.forEach((x, laneIndex) => {
      for (let row = 0; row < 4; row += 1) {
        for (let i = 0; i <= row; i += 1) {
          const px = x + (i - row / 2) * PIN_DX
          const pz = HEAD_PIN_Z - row * PIN_ROW_DZ
          const matrix = new THREE.Matrix4().makeTranslation(px, laneTop, pz)
          this.pinBaseMatrices[p] = matrix
          this.pins.setMatrixAt(p, matrix)
          if (laneIndex === STRIKE_LANE) {
            const dir = new THREE.Vector2(px - (x + 0.07), pz - (HEAD_PIN_Z + 0.25) - 0.55)
            dir.x *= 1.3 + rand() * 0.6
            dir.normalize()
            this.pinFlights.push({
              index: p,
              base: new THREE.Vector2(px, pz),
              dir,
              distance: 0.7 + rand() * 1.9 + row * 0.2,
              delay: row * 0.045 + rand() * 0.04,
              hop: 0.06 + rand() * 0.2,
              spin: (rand() - 0.5) * 7,
              tiltJitter: 0.9 + rand() * 0.14,
            })
          }
          p += 1
        }
      }
    })
    scene.add(this.pins)

    // ---- Balls -------------------------------------------------------------
    const ballGeo = new THREE.SphereGeometry(BALL_R, 48, 32)
    this.heroBall = add(
      ballGeo,
      new THREE.MeshPhysicalMaterial({
        map: ballTex,
        color: '#e2632a',
        roughness: 0.2,
        clearcoat: 1,
        clearcoatRoughness: 0.03,
      }),
      LANE_X[STRIKE_LANE],
      BALL_R + 0.09,
      BALL_REST_Z,
      { cast: true },
    )

    const palette = ['#e39b2d', '#c4471f', '#1f3260', '#6b1d1d', '#d8cfc0', '#2b2f38', '#3d2a5c', '#b5651d']
    const ballSpots: [number, number, number][] = []
    // ball returns between lanes 1–2 and 3–4
    for (const x of [-2, 2]) {
      add(new RoundedBoxGeometry(0.44, 0.52, 1.8, 2, 0.12), hoodMat, x, 0.26, 1.75, { cast: true, receive: true })
      add(new THREE.BoxGeometry(0.03, 0.015, 1.5), frameMat, x, 0.525, 1.75)
      for (const z of [1.25, 1.62, 1.99]) ballSpots.push([x, 0.52 + BALL_R, z])
    }
    // wall racks on both side aisles
    for (const x of [-6.95, 6.95]) {
      add(new RoundedBoxGeometry(0.62, 0.5, 3.4, 2, 0.05), darkMat, x, 0.25, 1.4, { cast: true, receive: true })
      add(new THREE.BoxGeometry(0.62, 0.06, 3.4), woodMat, x, 1.02, 1.4, { cast: true })
      for (const pz of [0.1, 2.7]) add(new THREE.BoxGeometry(0.05, 0.52, 0.05), frameMat, x, 0.76, pz)
      for (let i = 0; i < 6; i += 1) {
        const z = 0.15 + i * 0.5
        ballSpots.push([x, 0.5 + BALL_R, z])
        ballSpots.push([x, 1.05 + BALL_R, z + 0.25])
      }
    }
    const balls = new THREE.InstancedMesh(ballGeo, ballMat, ballSpots.length)
    const ballColor = new THREE.Color()
    ballSpots.forEach(([x, y, z], i) => {
      this.q1.setFromEuler(new THREE.Euler(rand() * 6, rand() * 6, rand() * 6))
      this.m1.compose(this.v1.set(x, y, z), this.q1, this.v2.set(1, 1, 1))
      balls.setMatrixAt(i, this.m1)
      balls.setColorAt(i, ballColor.set(palette[i % palette.length]))
    })
    balls.castShadow = high
    scene.add(balls)

    // ---- Seating and scoring ----------------------------------------------
    for (const x of [-2, 2]) {
      add(new RoundedBoxGeometry(2.7, 0.44, 0.78, 3, 0.1), seatMat, x, 0.3, 4.65, { cast: true, receive: true })
      add(new RoundedBoxGeometry(2.7, 0.6, 0.18, 3, 0.07), seatMat, x, 0.72, 5.0, { cast: true })
      add(new THREE.BoxGeometry(2.5, 0.08, 0.64), woodMat, x, 0.06, 4.65)

      const monitor = new THREE.Group()
      monitor.position.set(x, 3.75, 0.35)
      monitor.rotation.x = -0.26
      monitor.scale.setScalar(0.72)
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.82, 1.05, 0.07), frameMat)
      monitor.add(frame)
      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(1.72, 0.96),
        new THREE.MeshBasicMaterial({
          map: this.tex(createScoreScreenTexture(x < 0 ? 1 : 3, x < 0 ? 2 : 4)),
          color: new THREE.Color(0.85, 0.85, 0.85),
        }),
      )
      screen.position.z = 0.037
      monitor.add(screen)
      scene.add(monitor)
      add(new THREE.CylinderGeometry(0.012, 0.012, 0.6, 6), frameMat, x, 4.4, 0.3)
    }

    // ---- Atmosphere: dust in the light ------------------------------------
    const moteCount = high ? 420 : 180
    const positions = new Float32Array(moteCount * 3)
    for (let i = 0; i < moteCount; i += 1) {
      positions[i * 3] = (rand() - 0.5) * 14
      positions[i * 3 + 1] = 0.3 + rand() * 4.2
      positions[i * 3 + 2] = 5 - rand() * 19
    }
    const moteGeo = new THREE.BufferGeometry()
    moteGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    this.motes = new THREE.Points(
      moteGeo,
      new THREE.PointsMaterial({
        size: 0.035,
        map: this.tex(createMoteTexture()),
        color: '#ffcf8a',
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    scene.add(this.motes)
  }

  /** A lathe-turned pin with UVs mapped to height (for the neck stripes). */
  private createPinGeometry() {
    const H = 0.46
    const inch = H / 15
    const profile: [number, number][] = [
      [0, 0],
      [1.0, 0],
      [1.55, 1],
      [2.15, 2.5],
      [2.385, 4.5],
      [2.2, 6],
      [1.62, 7.5],
      [1.02, 9],
      [0.9, 10],
      [1.12, 11.5],
      [1.27, 12.8],
      [1.08, 14],
      [0.62, 14.7],
      [0, 15],
    ]
    const curve = new THREE.SplineCurve(profile.map(([r, y]) => new THREE.Vector2(r * inch, y * inch)))
    const points = curve.getPoints(56)
    points[0].set(0, 0)
    points[points.length - 1].set(0, H)
    const geometry = new THREE.LatheGeometry(points, 28)
    const pos = geometry.getAttribute('position')
    const uv = geometry.getAttribute('uv')
    for (let i = 0; i < pos.count; i += 1) uv.setY(i, pos.getY(i) / H)
    uv.needsUpdate = true
    geometry.computeVertexNormals()
    return geometry
  }
}
