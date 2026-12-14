import { describe, expect, it } from 'vitest'
import { CLOCK, formatClock } from '@/lib/format-clock'

describe('formatClock', () => {
  it('is 24-hour and two-digit even in a 12-hour locale', () => {
    // Pinned locale and zone, so the assertion holds on any machine; the app passes `undefined`.
    const text = new Date('2026-12-14T18:05:00Z').toLocaleTimeString('en-US', { ...CLOCK, timeZone: 'UTC' })
    expect(text).toBe('18:05')
  })

  it('renders midnight as 00, not 24', () => {
    const text = new Date('2026-12-14T00:30:00Z').toLocaleTimeString('en-US', { ...CLOCK, timeZone: 'UTC' })
    expect(text).toBe('00:30')
  })

  it('never carries a day period', () => {
    expect(formatClock('2026-12-14T18:05:00Z', 'UTC')).not.toMatch(/AM|PM/i)
    expect(formatClock('2026-12-14T18:05:00Z', 'UTC')).toMatch(/^\d{2}.\d{2}$/)
  })
})
