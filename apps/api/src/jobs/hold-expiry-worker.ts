import { expireHeldBookings } from '../services/hold-expiry.js'

export const DEFAULT_HOLD_EXPIRY_INTERVAL_MS = 30_000

export interface HoldExpiryWorker {
  stop: () => Promise<void>
}

export function startHoldExpiryWorker(
  intervalMs = DEFAULT_HOLD_EXPIRY_INTERVAL_MS,
): HoldExpiryWorker {
  let timer: NodeJS.Timeout | undefined
  let stopped = false
  let currentRun: Promise<void> | null = null

  function scheduleNextRun(): void {
    if (stopped) {
      return
    }

    timer = setTimeout(run, intervalMs)
    timer.unref()
  }

  function run(): void {
    if (stopped) {
      return
    }

    currentRun = expireHeldBookings()
      .then((expiredCount) => {
        if (expiredCount > 0) {
          console.log(`Expired ${expiredCount} booking hold(s) and released their shoes.`)
        }
      })
      .catch((error: unknown) => {
        console.error('Booking hold expiry worker failed.', error)
      })
      .finally(() => {
        currentRun = null
        scheduleNextRun()
      })
  }

  timer = setTimeout(run, 0)
  timer.unref()

  return {
    async stop(): Promise<void> {
      stopped = true

      if (timer) {
        clearTimeout(timer)
        timer = undefined
      }

      await currentRun
    },
  }
}
