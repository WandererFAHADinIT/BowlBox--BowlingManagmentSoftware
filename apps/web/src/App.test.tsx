import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { createBookingApiMock } from './test/bookingApiMock.ts'

const TEST_NOW = new Date('2026-11-14T02:00:00.000Z')

describe('App Routing', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(TEST_NOW)
    createBookingApiMock(TEST_NOW)
  })

  it('renders the marketing homepage at "/"', () => {
    window.history.pushState({}, '', '/')
    render(<App />)

    // Verify main headline and key homepage elements
    expect(
      screen.getByRole('heading', { level: 1, name: /Bowl different\./i }),
    ).toBeInTheDocument()

    // Every booking CTA on the landing page must lead to the booking engine
    const bookLinks = screen.getAllByRole('link', { name: /Book your lane/i })
    expect(bookLinks.length).toBeGreaterThan(0)
    for (const link of bookLinks) {
      expect(link).toHaveAttribute('href', '/book')
    }
  })

  it('renders the customer booking engine at "/book"', async () => {
    window.history.pushState({}, '', '/book')
    render(<App />)

    // Verify booking page headline
    expect(
      await screen.findByRole('heading', {
        name: 'Your lane is waiting.',
      }),
    ).toBeInTheDocument()
  })

  it('renders the staff login interface at "/staff/login"', async () => {
    window.history.pushState({}, '', '/staff/login')
    render(<App />)

    // Verify staff login card and back link
    expect(
      await screen.findByRole('heading', {
        name: /Sign in to the venue desk/i,
      }),
    ).toBeInTheDocument()

    const backLink = screen.getByRole('link', { name: /Back to public booking/i })
    expect(backLink).toHaveAttribute('href', '/book')
  })
})
