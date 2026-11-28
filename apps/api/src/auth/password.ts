import {
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto'

const SCRYPT_N = 16_384
const SCRYPT_R = 8
const SCRYPT_P = 1
const SCRYPT_KEY_LENGTH = 64
const SCRYPT_MAX_MEMORY = 64 * 1024 * 1024
const PASSWORD_HASH_VERSION = 'scrypt'

function deriveKey(
  password: string,
  salt: Buffer,
  keyLength: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      keyLength,
      {
        N: SCRYPT_N,
        r: SCRYPT_R,
        p: SCRYPT_P,
        maxmem: SCRYPT_MAX_MEMORY,
      },
      (error, derivedKey) => {
        if (error) {
          reject(error)
          return
        }

        resolve(derivedKey)
      },
    )
  })
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const derivedKey = await deriveKey(password, salt, SCRYPT_KEY_LENGTH)

  return [
    PASSWORD_HASH_VERSION,
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    salt.toString('base64url'),
    derivedKey.toString('base64url'),
  ].join('$')
}

export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  const parts = storedHash.split('$')

  if (parts.length !== 6 || parts[0] !== PASSWORD_HASH_VERSION) {
    return false
  }

  const [, rawN, rawR, rawP, encodedSalt, encodedHash] = parts
  const n = Number(rawN)
  const r = Number(rawR)
  const p = Number(rawP)

  if (
    !Number.isInteger(n) ||
    !Number.isInteger(r) ||
    !Number.isInteger(p) ||
    n < 2 ||
    r < 1 ||
    p < 1
  ) {
    return false
  }

  let salt: Buffer
  let expected: Buffer

  try {
    salt = Buffer.from(encodedSalt, 'base64url')
    expected = Buffer.from(encodedHash, 'base64url')
  } catch {
    return false
  }

  if (salt.length < 8 || expected.length < 16) {
    return false
  }

  try {
    const actual = await new Promise<Buffer>((resolve, reject) => {
      scrypt(
        password,
        salt,
        expected.length,
        {
          N: n,
          r,
          p,
          maxmem: SCRYPT_MAX_MEMORY,
        },
        (error, derivedKey) => {
          if (error) {
            reject(error)
            return
          }

          resolve(derivedKey)
        },
      )
    })

    return timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

/**
 * Consumes password-verification work even when no account exists, so login
 * timing does not reveal whether an email address is registered.
 */
export async function consumePasswordWork(password: string): Promise<void> {
  try {
    await deriveKey(password, randomBytes(16), SCRYPT_KEY_LENGTH)
  } catch {
    // The caller still returns the generic invalid-credentials response.
  }
}
