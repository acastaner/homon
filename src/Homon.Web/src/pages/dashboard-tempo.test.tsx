import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest'
import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { COLLAPSED_SECTIONS_STORAGE_KEY, writeCollapsedSections } from '@/lib/collapsed-sections'
import { SECTION_ORDER_STORAGE_KEY, writeSectionOrder } from '@/lib/section-order'

import { DashboardPage } from '@/pages/dashboard-page'
import { renderWithProviders } from '@/test/render'
import { stubFetch } from '@/test/fetch'

/*
 * The dashboard's Tempo section (factory job f003, issue #30), tested at seam 5 of the parent spec
 * #28: the dashboard page rendered with `stubFetch`. Every instant below is Paris time, written with
 * Paris's winter offset exactly as the API sends it; the SPA must take every boundary from the
 * payload and do no Tempo-day arithmetic of its own.
 */

/** Everything else the dashboard reads, held constant so only Tempo varies. One group, "Hosts". */
const otherSections = {
  '/api/v1/status': {
    body: {
      totals: { up: 1, unstable: 0, down: 0, unknown: 0, paused: 0, uptimePercent: 100 },
      probes: [
        {
          id: 'probe-1',
          name: 'Router',
          kind: 'ping',
          state: 'up',
          detail: null,
          lastCheckedAt: null,
          uptimePercent: 100,
          sparkline: [],
        },
      ],
      groups: [{ id: 'group-hosts', name: 'Hosts', probeIds: ['probe-1'] }],
      ungroupedProbeIds: [],
      generatedAt: '2026-01-01T00:00:00Z',
    },
  },
  '/api/v1/links': { body: [] },
  '/api/v1/pages': { body: [] },
  '/api/v1/weather': { status: 204 },
}

/**
 * The normal fixture (spec, Acceptance criteria): Sunday 13 December 2026 14:20 Paris, today Blue,
 * tomorrow Red, Red 4 used / 18 left, White 5 used / 38 left, season "2026–2027".
 */
const normal = {
  today: { date: '2026-12-13', colour: 'blue', start: '2026-12-13T06:00:00+01:00', end: '2026-12-14T06:00:00+01:00' },
  tomorrow: {
    date: '2026-12-14',
    state: 'announced',
    colour: 'red',
    start: '2026-12-14T06:00:00+01:00',
    end: '2026-12-15T06:00:00+01:00',
  },
  season: { label: '2026–2027', redUsed: 4, redRemaining: 18, whiteUsed: 5, whiteRemaining: 38 },
  now: '2026-12-13T14:20:00+01:00',
}

function withTempo(route: { status?: number; body?: unknown }) {
  return stubFetch({ ...otherSections, '/api/v1/tempo': route })
}

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

describe('DashboardPage, Tempo presence', () => {
  it('AC-1: leaves Tempo out entirely when the module is off (204)', async () => {
    withTempo({ status: 204 })
    renderWithProviders(<DashboardPage />)

    await screen.findByRole('region', { name: 'Hosts' })
    // Let the Tempo query settle before asserting its absence.
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(screen.queryByRole('region', { name: 'Tempo' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Tempo' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Tempo/)).not.toBeInTheDocument()
    expect(screen.queryByText('Paris time')).not.toBeInTheDocument()
  })

  it('AC-2: renders no Tempo region while GET /tempo has not answered', async () => {
    const pending = new Promise<Response>(() => {})
    withTempo({ status: 204 })
    const stubbed = globalThis.fetch
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string, init?: RequestInit) => (input === '/api/v1/tempo' ? pending : stubbed(input, init))),
    )
    renderWithProviders(<DashboardPage />)

    expect(await screen.findByRole('region', { name: 'Hosts' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Links' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Weather' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Tempo' })).not.toBeInTheDocument()
  })

  it('AC-3: shows a region named Tempo whose heading is exactly "Tempo", with "Paris time" beside it', async () => {
    withTempo({ body: normal })
    renderWithProviders(<DashboardPage />)

    const tempo = await screen.findByRole('region', { name: 'Tempo' })
    const heading = within(tempo).getByRole('heading', { level: 2 })

    expect(heading.textContent).toBe('Tempo')
    const meta = within(tempo).getByText('Paris time')
    expect(heading).not.toContainElement(meta)
    // In the header row, beside the heading, not down in the panel.
    expect(meta.parentElement).toContainElement(heading)
  })
})

/** The level-2 headings in document order, as the e2e suite reads them. */
function headingOrder(): (string | null)[] {
  return screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
}

describe('DashboardPage, the Tempo section among the others', () => {
  it('AC-4: collapses like every other section and remembers it under the id "tempo"', async () => {
    const user = userEvent.setup()
    withTempo({ body: normal })
    renderWithProviders(<DashboardPage />)

    const tempo = await screen.findByRole('region', { name: 'Tempo' })
    const toggle = within(tempo).getByRole('button', { name: 'Tempo' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')

    await user.click(toggle)

    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(within(tempo).getByText('Today', { exact: true })).not.toBeVisible()
    expect(window.localStorage.getItem(COLLAPSED_SECTIONS_STORAGE_KEY)).toBe('["tempo"]')
  })

  it('AC-5: keeps a remembered Tempo collapse while the module is off', async () => {
    const user = userEvent.setup()
    writeCollapsedSections(['tempo'])
    withTempo({ status: 204 })
    renderWithProviders(<DashboardPage />)

    await screen.findByRole('region', { name: 'Hosts' })
    await user.click(screen.getByRole('button', { name: 'Hosts' }))

    expect(JSON.parse(window.localStorage.getItem(COLLAPSED_SECTIONS_STORAGE_KEY)!)).toEqual(
      expect.arrayContaining(['tempo', 'group-hosts']),
    )
  })

  it('AC-5: keeps a remembered Tempo position while the module is off', async () => {
    const user = userEvent.setup()
    writeSectionOrder(['weather', 'tempo', 'group-hosts', 'links'])
    withTempo({ status: 204 })
    renderWithProviders(<DashboardPage />)

    await screen.findByRole('region', { name: 'Hosts' })
    await user.click(screen.getByRole('button', { name: 'Reorder sections' }))
    await user.click(screen.getByRole('button', { name: 'Move Links up' }))

    const stored = JSON.parse(window.localStorage.getItem(SECTION_ORDER_STORAGE_KEY)!) as string[]
    expect(stored.indexOf('tempo')).toBe(1)
  })

  it('AC-6: moves up and down in arrange mode, as the other sections do', async () => {
    const user = userEvent.setup()
    withTempo({ body: normal })
    renderWithProviders(<DashboardPage />)
    await screen.findByRole('region', { name: 'Tempo' })

    await user.click(screen.getByRole('button', { name: 'Reorder sections' }))
    expect(screen.getByRole('button', { name: 'Move Tempo up' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Move Tempo down' }))
    expect(headingOrder()).toEqual(['Hosts', 'Tempo', 'Links', 'Weather'])

    await user.click(screen.getByRole('button', { name: 'Move Tempo up' }))
    expect(headingOrder()).toEqual(['Tempo', 'Hosts', 'Links', 'Weather'])
  })

  it('AC-7: sits first on a first visit, above the probe groups, as drawn (OQ-1)', async () => {
    withTempo({ body: normal })
    renderWithProviders(<DashboardPage />)
    await screen.findByRole('region', { name: 'Tempo' })

    expect(headingOrder()).toEqual(['Tempo', 'Hosts', 'Links', 'Weather'])
  })
})

/**
 * What a screen reader can reach inside `element`: its text with every `aria-hidden="true"` subtree
 * left out. Joined with spaces so adjacent blocks do not run together.
 */
function accessibleText(element: Element): string {
  const parts: string[] = []
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.textContent ?? '')
      return
    }
    if (node instanceof Element && node.getAttribute('aria-hidden') === 'true') {
      return
    }
    node.childNodes.forEach(walk)
    if (node instanceof Element) {
      parts.push(' ')
    }
  }
  walk(element)
  return parts.join('').replace(/\s+/g, ' ').trim()
}

/** A payload for another moment, built from the instants a state needs. */
function tempoAt(fields: {
  now: string
  today: [date: string, colour: string, start: string, end: string]
  tomorrow: [date: string, state: string, colour: string | null, end: string]
}) {
  const [todayDate, todayColour, todayStart, todayEnd] = fields.today
  const [tomorrowDate, state, colour, tomorrowEnd] = fields.tomorrow
  return {
    ...normal,
    now: fields.now,
    today: { date: todayDate, colour: todayColour, start: todayStart, end: todayEnd },
    tomorrow: { date: tomorrowDate, state, colour, start: todayEnd, end: tomorrowEnd },
  }
}

/** Wednesday 16 December 09:10, today White, tomorrow not announced yet. */
const notAnnounced = tempoAt({
  now: '2026-12-16T09:10:00+01:00',
  today: ['2026-12-16', 'white', '2026-12-16T06:00:00+01:00', '2026-12-17T06:00:00+01:00'],
  tomorrow: ['2026-12-17', 'notAnnounced', null, '2026-12-18T06:00:00+01:00'],
})

/** Tuesday 15 December 03:00: Monday's Red day is still in force, Tuesday's White comes at 06:00. */
const beforeSix = tempoAt({
  now: '2026-12-15T03:00:00+01:00',
  today: ['2026-12-14', 'red', '2026-12-14T06:00:00+01:00', '2026-12-15T06:00:00+01:00'],
  tomorrow: ['2026-12-15', 'announced', 'white', '2026-12-16T06:00:00+01:00'],
})

/** Wednesday 16 December 19:00, today Blue, tomorrow still not announced after the 18:00 cutoff. */
const unknownTomorrow = tempoAt({
  now: '2026-12-16T19:00:00+01:00',
  today: ['2026-12-16', 'blue', '2026-12-16T06:00:00+01:00', '2026-12-17T06:00:00+01:00'],
  tomorrow: ['2026-12-17', 'unknown', null, '2026-12-18T06:00:00+01:00'],
})

async function renderTempo(route: { status?: number; body?: unknown }) {
  const calls = withTempo(route)
  renderWithProviders(<DashboardPage />)
  const region = await screen.findByRole('region', { name: 'Tempo' })
  return { region, calls }
}

describe('DashboardPage, the five Tempo states', () => {
  it('AC-8: today and tomorrow announced: words, countdown, span, Now label and edge ticks', async () => {
    const { region } = await renderTempo({ body: normal })
    const t = within(region)

    expect(t.getByText('Today', { exact: true })).toBeInTheDocument()
    expect(t.getByText('Blue', { exact: true })).toBeInTheDocument()
    expect(t.getByText('ends in 15 h 40 min')).toBeInTheDocument()
    expect(t.getByText('Tomorrow', { exact: true })).toBeInTheDocument()
    expect(t.getByText('Red', { exact: true })).toBeInTheDocument()
    expect(t.getByText('Mon 14 Dec 06:00 → Tue 06:00')).toBeInTheDocument()
    expect(t.getByText('Now 14:20')).toBeInTheDocument()
    expect(t.getByText('Sun 06:00')).toBeInTheDocument()
    expect(t.getByText('Mon 06:00')).toBeInTheDocument()
    expect(t.getByText('Tue 06:00')).toBeInTheDocument()
  })

  it('AC-9: the footer counts the Red and White days left out of used plus left, and names the season', async () => {
    const { region } = await renderTempo({ body: normal })

    expect(region.textContent).toContain('Red days left 18/22')
    expect(region.textContent).toContain('White days left 38/43')
    expect(within(region).getByText('Season 2026–2027')).toBeInTheDocument()
  })

  it('AC-9: the totals come from the payload, never from constants', async () => {
    const { region } = await renderTempo({
      body: { ...normal, season: { label: '2027–2028', redUsed: 0, redRemaining: 20, whiteUsed: 1, whiteRemaining: 40 } },
    })

    expect(region.textContent).toContain('Red days left 20/20')
    expect(region.textContent).toContain('White days left 40/41')
    expect(within(region).getByText('Season 2027–2028')).toBeInTheDocument()
  })

  it('AC-10: tomorrow not announced yet reads as such, with no colour word', async () => {
    const { region } = await renderTempo({ body: notAnnounced })
    const t = within(region)

    expect(t.getByText('Not announced yet')).toBeInTheDocument()
    expect(t.getByText('usually around 11:00')).toBeInTheDocument()
    expect(t.getByText('White', { exact: true })).toBeInTheDocument()
    expect(t.getByText('ends in 20 h 50 min')).toBeInTheDocument()
    expect(t.queryByText('Blue', { exact: true })).not.toBeInTheDocument()
    expect(t.queryByText('Red', { exact: true })).not.toBeInTheDocument()
    expect(t.getAllByText('White', { exact: true })).toHaveLength(1)
  })

  it("AC-11: before 06:00, today is the previous date's Tempo day, still in force", async () => {
    const { region } = await renderTempo({ body: beforeSix })
    const t = within(region)

    expect(t.getByText('Red', { exact: true })).toBeInTheDocument()
    expect(t.getByText('ends in 3 h 00 min')).toBeInTheDocument()
    expect(t.getByText('White', { exact: true })).toBeInTheDocument()
    expect(t.getByText('Tue 15 Dec 06:00 → Wed 06:00')).toBeInTheDocument()
    expect(t.getByText('Mon 06:00')).toBeInTheDocument()
    expect(t.getByText('Tue 06:00')).toBeInTheDocument()
    expect(t.getByText('Wed 06:00')).toBeInTheDocument()
  })

  it('AC-12: tomorrow still not announced after the 18:00 cutoff reads Unknown', async () => {
    const { region } = await renderTempo({ body: unknownTomorrow })
    const t = within(region)

    expect(t.getByText('Unknown', { exact: true })).toBeInTheDocument()
    expect(t.getByText('not announced by 18:00')).toBeInTheDocument()
    expect(t.getByText('ends in 11 h 00 min')).toBeInTheDocument()
  })

  it('AC-13: the provider down with nothing stored shows one sentence and nothing else', async () => {
    const { region } = await renderTempo({
      status: 503,
      body: { title: 'Tempo is temporarily unavailable', status: 503 },
    })
    const t = within(region)

    expect(t.getByText('Tempo is temporarily unavailable.', { exact: true })).toBeInTheDocument()
    expect(t.queryByText('Today', { exact: true })).not.toBeInTheDocument()
    expect(t.queryByText('Tomorrow', { exact: true })).not.toBeInTheDocument()
    expect(t.queryByText(/days left/)).not.toBeInTheDocument()
    expect(t.queryByText(/^Now /)).not.toBeInTheDocument()
  })

  it('AC-14: with no season counts yet, shows today and tomorrow and no footer', async () => {
    const { region } = await renderTempo({ body: { ...normal, season: null } })
    const t = within(region)

    expect(t.getByText('Blue', { exact: true })).toBeInTheDocument()
    expect(t.getByText('Red', { exact: true })).toBeInTheDocument()
    expect(region.textContent).not.toMatch(/days left|Season/)
  })
})

/** The decorative mark beside a word: its preceding sibling, hidden from assistive technology. */
function markBeside(word: HTMLElement): Element | null {
  const mark = word.previousElementSibling
  return mark?.getAttribute('aria-hidden') === 'true' ? mark : null
}

describe('DashboardPage, Tempo colour marks', () => {
  it('AC-15: every colour word has a swatch beside it', async () => {
    const { region } = await renderTempo({ body: normal })

    expect(markBeside(within(region).getByText('Blue', { exact: true }))).toHaveAttribute('data-tempo-mark', 'blue')
    expect(markBeside(within(region).getByText('Red', { exact: true }))).toHaveAttribute('data-tempo-mark', 'red')
  })

  it('AC-15: not announced has its own mark beside its words', async () => {
    const { region } = await renderTempo({ body: notAnnounced })

    expect(markBeside(within(region).getByText('Not announced yet'))).toHaveAttribute('data-tempo-mark', 'notAnnounced')
  })

  it('AC-15: Unknown has its own mark beside its word', async () => {
    const { region } = await renderTempo({ body: unknownTomorrow })

    expect(markBeside(within(region).getByText('Unknown', { exact: true }))).toHaveAttribute('data-tempo-mark', 'unknown')
  })
})

describe('DashboardPage, Tempo for assistive technology', () => {
  it('AC-17: the band, its Now tick and label and its edge ticks are hidden from assistive technology', async () => {
    const { region } = await renderTempo({ body: normal })

    for (const text of ['Now 14:20', 'Sun 06:00', 'Mon 06:00', 'Tue 06:00']) {
      expect(within(region).getByText(text).closest('[aria-hidden="true"]')).not.toBeNull()
    }
  })

  it('AC-18: reads today and tomorrow as sentences, each fact once', async () => {
    const { region } = await renderTempo({ body: normal })
    const heard = accessibleText(region)

    expect(heard).toContain('Today: Blue, ends in 15 h 40 min.')
    expect(heard).toContain('Tomorrow: Red, Monday 14 December 06:00 to Tuesday 06:00.')
    expect(heard.match(/15 h 40 min/g)).toHaveLength(1)
    expect(heard).not.toContain('Mon 14 Dec')
    expect(heard).not.toContain('→')
    expect(heard).not.toContain('Now 14:20')
  })

  it('AC-19: reads tomorrow not announced yet as a sentence', async () => {
    const { region } = await renderTempo({ body: notAnnounced })
    const heard = accessibleText(region)

    expect(heard).toContain('Tomorrow: not announced yet, usually around 11:00.')
    expect(heard.match(/11:00/g)).toHaveLength(1)
  })

  it('AC-19: reads tomorrow Unknown as a sentence', async () => {
    const { region } = await renderTempo({ body: unknownTomorrow })
    const heard = accessibleText(region)

    expect(heard).toContain('Tomorrow: Unknown, not announced by 18:00.')
    expect(heard.match(/18:00/g)).toHaveLength(1)
  })

  it('AC-20: names each footer count with its total', async () => {
    const { region } = await renderTempo({ body: normal })
    const heard = accessibleText(region)

    expect(heard).toContain('Red days left: 18 of 22.')
    expect(heard).toContain('White days left: 38 of 43.')
    expect(heard).not.toContain('18/22')
  })

  it('AC-18: puts no level-2 heading and no live region inside the widget', async () => {
    const { region } = await renderTempo({ body: normal })

    expect(within(region).getAllByRole('heading')).toHaveLength(1)
    expect(region.querySelector('[role="status"], [aria-live]')).toBeNull()
  })
})

/** Advances fake time and lets React and the query settle. */
async function advance(milliseconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds)
  })
}

function tempoRequests(calls: { path: string }[]): number {
  return calls.filter((call) => call.path === '/api/v1/tempo').length
}

describe('DashboardPage, the Tempo clock', () => {
  it('AC-21: the Now label and the countdown move together, once a minute', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-13T14:20:00+01:00'))
    const { region } = await renderTempo({ body: normal })
    const t = within(region)
    expect(t.getByText('Now 14:20')).toBeInTheDocument()

    await advance(58_000)
    expect(t.getByText('Now 14:20')).toBeInTheDocument()
    expect(t.getByText('ends in 15 h 40 min')).toBeInTheDocument()

    await advance(2_000)
    expect(t.getByText('Now 14:21')).toBeInTheDocument()
    expect(t.getByText('ends in 15 h 39 min')).toBeInTheDocument()
  })

  it('AC-21: ticks on the minute boundary of the displayed time, not a minute after the answer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-13T14:20:30+01:00'))
    const { region } = await renderTempo({ body: { ...normal, now: '2026-12-13T14:20:30+01:00' } })
    const t = within(region)

    await advance(28_000)
    expect(t.getByText('Now 14:20')).toBeInTheDocument()

    await advance(3_000)
    expect(t.getByText('Now 14:21')).toBeInTheDocument()
    expect(t.getByText('ends in 15 h 39 min')).toBeInTheDocument()
  })

  it("AC-22: the clock runs from the payload's now, not the browser's wall clock", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    // Five and a half hours out, as a neglected wall tablet's clock might be.
    vi.setSystemTime(new Date('2026-12-13T08:50:00+01:00'))
    const { region } = await renderTempo({ body: normal })
    const t = within(region)

    expect(t.getByText('Now 14:20')).toBeInTheDocument()
    expect(t.getByText('ends in 15 h 40 min')).toBeInTheDocument()
  })

  it('AC-23: asks for the next Tempo day as soon as today ends, holding at the boundary meanwhile', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-14T05:58:00+01:00'))
    const almostSix = { ...normal, now: '2026-12-14T05:58:00+01:00' }
    const { region, calls } = await renderTempo({ body: almostSix })
    expect(within(region).getByText('ends in 0 h 02 min')).toBeInTheDocument()
    const before = tempoRequests(calls)

    await advance(60_000)
    expect(tempoRequests(calls)).toBe(before)

    await advance(60_000)
    expect(tempoRequests(calls)).toBe(before + 1)
  })

  it('AC-23: holds the countdown at zero and the tick at 06:00 until the next day arrives', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-14T05:59:00+01:00'))
    let release: ((response: Response) => void) | undefined
    withTempo({ body: { ...normal, now: '2026-12-14T05:59:00+01:00' } })
    const stubbed = globalThis.fetch
    let tempoCalls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string, init?: RequestInit) => {
        if (input === '/api/v1/tempo' && ++tempoCalls > 1) {
          return new Promise<Response>((resolve) => {
            release = resolve
          })
        }
        return stubbed(input, init)
      }),
    )
    renderWithProviders(<DashboardPage />)
    const region = await screen.findByRole('region', { name: 'Tempo' })

    await advance(60_000)
    expect(tempoCalls).toBe(2)
    expect(within(region).getByText('ends in 0 h 00 min')).toBeInTheDocument()
    expect(within(region).getByText('Now 06:00')).toBeInTheDocument()

    await advance(5 * 60_000)
    expect(within(region).getByText('ends in 0 h 00 min')).toBeInTheDocument()
    expect(within(region).getByText('Now 06:00')).toBeInTheDocument()
    release?.(new Response(null, { status: 204 }))
  })

  it('AC-24: refreshes every 15 minutes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-13T14:20:00+01:00'))
    const { calls } = await renderTempo({ body: normal })
    const before = tempoRequests(calls)

    await advance(14 * 60_000)
    expect(tempoRequests(calls)).toBe(before)

    await advance(60_000 + 1_000)
    expect(tempoRequests(calls)).toBe(before + 1)
  })
})
