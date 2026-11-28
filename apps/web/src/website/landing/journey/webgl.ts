/** Lightweight capability probes — kept out of the (lazy) three.js chunk. */

export function isWebGLAvailable(): boolean {
  if (typeof window === 'undefined' || typeof window.WebGLRenderingContext === 'undefined') return false
  try {
    const probe = document.createElement('canvas')
    return Boolean(probe.getContext('webgl2') || probe.getContext('webgl'))
  } catch {
    return false
  }
}

export function matches(query: string): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches
}

export const prefersReducedMotion = () => matches('(prefers-reduced-motion: reduce)')

export const isCoarsePointer = () => matches('(hover: none) and (pointer: coarse)')
