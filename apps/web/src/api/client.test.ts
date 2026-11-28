import { demoVenue } from '@bowlbox/shared'
import { describe, expect, it, vi } from 'vitest'

import {
  ApiClientError,
  fetchAvailability,
  fetchVenue,
  getApiErrorMessage,
} from './client.ts'

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as Response
}

describe('API client', () => {
  it('fetches and validates venue settings from the API base URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(demoVenue))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchVenue()).resolves.toEqual(demoVenue)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/venue',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('encodes the availability date query', async () => {
    const availability = {
      venueId: demoVenue.id,
      date: '2026-11-14',
      timezone: demoVenue.timezone,
      slots: [],
    }
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(availability))
    vi.stubGlobal('fetch', fetchMock)

    await fetchAvailability('2026-11-14')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/availability?date=2026-11-14',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('surfaces the API error envelope', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          error: {
            code: 'hold_expired',
            message: 'The booking hold has expired.',
          },
        },
        409,
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const error = await fetchVenue().catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ApiClientError)
    expect(error).toMatchObject({
      code: 'hold_expired',
      status: 409,
      message: 'The booking hold has expired.',
    })
    expect(getApiErrorMessage(error)).toBe('The booking hold has expired.')
  })

  it('turns transport failures into a clear network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    const error = await fetchVenue().catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ApiClientError)
    expect(error).toMatchObject({ code: 'network_error' })
    expect(getApiErrorMessage(error)).toMatch(/API is running/i)
  })

  it('rejects responses that do not match the shared contract', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ unexpected: true })),
    )

    const error = await fetchVenue().catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ApiClientError)
    expect(error).toMatchObject({ code: 'unexpected_response' })
  })
})
