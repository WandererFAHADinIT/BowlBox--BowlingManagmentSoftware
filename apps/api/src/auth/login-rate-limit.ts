const MAX_FAILED_ATTEMPTS = 5
const ATTEMPT_WINDOW_MS = 15 * 60_000

interface AttemptState {
  failures: number[]
}

const attempts = new Map<string, AttemptState>()

export function loginRateLimitKey(
  ipAddress: string,
  email: string,
): string {
  return `${ipAddress}:${email.trim().toLowerCase()}`
}

export function checkLoginRateLimit(
  key: string,
  now = Date.now(),
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const state = attempts.get(key)

  if (!state) {
    return { allowed: true }
  }

  state.failures = state.failures.filter(
    (timestamp) => now - timestamp < ATTEMPT_WINDOW_MS,
  )

  if (state.failures.length < MAX_FAILED_ATTEMPTS) {
    if (state.failures.length === 0) {
      attempts.delete(key)
    }

    return { allowed: true }
  }

  const oldestFailure = state.failures[0] ?? now
  const retryAfterMs = Math.max(
    1_000,
    ATTEMPT_WINDOW_MS - (now - oldestFailure),
  )

  return {
    allowed: false,
    retryAfterSeconds: Math.ceil(retryAfterMs / 1_000),
  }
}

export function recordFailedLogin(key: string, now = Date.now()): void {
  const state = attempts.get(key) ?? { failures: [] }

  state.failures = state.failures.filter(
    (timestamp) => now - timestamp < ATTEMPT_WINDOW_MS,
  )
  state.failures.push(now)
  attempts.set(key, state)
}

export function clearLoginRateLimit(key: string): void {
  attempts.delete(key)
}

export function resetLoginRateLimits(): void {
  attempts.clear()
}
