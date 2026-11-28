import 'dotenv/config'

const DEFAULT_PORT = 4000
const DEFAULT_VENUE_ID = 'bowlbox-demo'
const DEFAULT_SESSION_TTL_MINUTES = 12 * 60
const DEFAULT_TRUSTED_WEB_ORIGIN = 'http://localhost:5173'
export const DEFAULT_WALK_IN_PAYMENT_TOKEN_SECRET =
  'bowlbox-development-walk-in-payment-token-secret'

function parsePort(value: string | undefined): number {
  if (value === undefined || value.trim() === '') {
    return DEFAULT_PORT
  }

  const port = Number(value)

  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`PORT must be an integer between 1 and 65535. Received "${value}".`)
  }

  return port
}

function parseSessionTtlMinutes(value: string | undefined): number {
  if (value === undefined || value.trim() === '') {
    return DEFAULT_SESSION_TTL_MINUTES
  }

  const minutes = Number(value)

  if (!Number.isInteger(minutes) || minutes < 15 || minutes > 7 * 24 * 60) {
    throw new Error(
      `STAFF_SESSION_TTL_MINUTES must be an integer between 15 and 10080. Received "${value}".`,
    )
  }

  return minutes
}

function parseTrustedWebOrigin(
  value: string | undefined,
  nodeEnv: string,
): string {
  const configuredOrigin = value?.trim()

  if (!configuredOrigin) {
    if (nodeEnv === 'production') {
      throw new Error('TRUSTED_WEB_ORIGIN is required in production.')
    }

    return DEFAULT_TRUSTED_WEB_ORIGIN
  }

  let url: URL

  try {
    url = new URL(configuredOrigin)
  } catch {
    throw new Error(
      `TRUSTED_WEB_ORIGIN must be an absolute http(s) origin. Received "${value}".`,
    )
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(
      `TRUSTED_WEB_ORIGIN must use http or https. Received "${value}".`,
    )
  }

  return url.origin
}

export function parseWalkInPaymentTokenSecret(
  value: string | undefined,
  nodeEnv: string,
): string {
  const configuredSecret = value?.trim()

  if (!configuredSecret) {
    if (nodeEnv !== 'development' && nodeEnv !== 'test') {
      throw new Error(
        'WALK_IN_PAYMENT_TOKEN_SECRET is required outside development and test environments.',
      )
    }

    return DEFAULT_WALK_IN_PAYMENT_TOKEN_SECRET
  }

  if (
    nodeEnv !== 'development' &&
    nodeEnv !== 'test' &&
    configuredSecret === DEFAULT_WALK_IN_PAYMENT_TOKEN_SECRET
  ) {
    throw new Error(
      'WALK_IN_PAYMENT_TOKEN_SECRET cannot use the default development secret outside development and test environments.',
    )
  }

  if (configuredSecret.length < 32) {
    throw new Error(
      'WALK_IN_PAYMENT_TOKEN_SECRET must be at least 32 characters long.',
    )
  }

  return configuredSecret
}

const databaseUrl = process.env.DATABASE_URL?.trim()

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required. Copy apps/api/.env.example to apps/api/.env.')
}

const nodeEnv = process.env.NODE_ENV?.trim() || 'development'

export const env = {
  nodeEnv,
  port: parsePort(process.env.PORT),
  databaseUrl,
  demoVenueId: process.env.DEMO_VENUE_ID?.trim() || DEFAULT_VENUE_ID,
  trustedWebOrigin: parseTrustedWebOrigin(
    process.env.TRUSTED_WEB_ORIGIN,
    nodeEnv,
  ),
  staffSessionTtlMinutes: parseSessionTtlMinutes(
    process.env.STAFF_SESSION_TTL_MINUTES,
  ),
  walkInPaymentTokenSecret: parseWalkInPaymentTokenSecret(
    process.env.WALK_IN_PAYMENT_TOKEN_SECRET,
    nodeEnv,
  ),
} as const
