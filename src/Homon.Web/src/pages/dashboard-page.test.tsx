import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { COLLAPSED_SECTIONS_STORAGE_KEY, writeCollapsedSections } from '@/lib/collapsed-sections'
import { SECTION_ORDER_STORAGE_KEY, writeSectionOrder } from '@/lib/section-order'
import { DashboardPage } from '@/pages/dashboard-page'
import { renderWithProviders } from '@/test/render'
import { stubFetch } from '@/test/fetch'

/**
 * One day of the weather payload. A helper because WeatherDayResponse carries ten fields
 * since plan 020 and only four of them matter to any assertion here.
 */
function day(date: string, condition: string, high: number, low: number) {
  return {
    date,
    condition,
    high,
    low,
    precipitationSum: 0,
    snowfallSum: 0,
    windSpeedMax: 18,
    windGustsMax: 30,
    sunrise: '07:10',
    sunset: '18:53',
  }
}

/** The loaded-weather body the widget tests share. */
const loadedWeather = {
  place: 'Test location',
  units: 'metric',
  current: { temperature: 18.4, apparentTemperature: 17.2, windSpeed: 12.1, condition: 'clear', isDay: true },
  today: day('2026-01-01', 'clear', 20, 12),
  forecast: [day('2026-01-02', 'partlyCloudy', 19, 11)],
  hourly: [],
  warnings: [],
  fetchedAt: '2026-01-01T00:00:00Z',
  stale: false,
}

const statusWithASharedProbe = {
  '/api/v1/status': {
    body: {
      totals: { up: 1, unstable: 0, down: 0, unknown: 0, paused: 0, uptimePercent: 100 },
      probes: [
        {
          id: 'probe-1',
          name: 'Shared device',
          kind: 'ping',
          state: 'up',
          detail: null,
          lastCheckedAt: null,
          uptimePercent: 100,
          sparkline: [],
        },
      ],
      groups: [
        { id: 'group-hosts', name: 'Hosts', probeIds: ['probe-1'] },
        { id: 'group-storage', name: 'Storage', probeIds: ['probe-1'] },
      ],
      ungroupedProbeIds: [],
      generatedAt: '2026-01-01T00:00:00Z',
    },
  },
  // Every DashboardPage render also fetches its Links, Pages and Weather sections —
  // declared here so the existing group-related assertions below don't have to know that.
  '/api/v1/links': { body: [] },
  '/api/v1/pages': { body: [] },
  '/api/v1/weather': { status: 204 },
  '/api/v1/tempo': { status: 204 },
}

const twoLinks = {
  '/api/v1/links': {
    body: [
      { id: 'link-1', title: 'NAS', url: 'https://nas.invalid', description: null, createdAt: '', updatedAt: '' },
      {
        id: 'link-2',
        title: 'Router',
        url: 'https://router.invalid',
        description: 'Admin UI',
        createdAt: '',
        updatedAt: '',
      },
    ],
  },
}

/**
 * One message probe, which is what plan 021 added to this payload: the chip word comes from what
 * the reporter claimed and the body is present only because its reporter is reader-visible.
 */
function statusWithAMessageProbe(message: {
  status: string
  overdue: boolean
  body: string | null
}) {
  return {
    '/api/v1/status': {
      body: {
        totals: { up: 1, unstable: 0, down: 0, unknown: 0, paused: 0, uptimePercent: 100 },
        probes: [
          {
            id: 'probe-9',
            name: 'Clockmaster backup',
            kind: 'message',
            state: message.overdue || message.status === 'failure' ? 'down' : 'up',
            detail: 'message: success, reported 2026-10-01 04:30Z',
            lastCheckedAt: null,
            uptimePercent: 100,
            sparkline: [],
            message,
          },
        ],
        groups: [],
        ungroupedProbeIds: ['probe-9'],
        generatedAt: '2026-01-01T00:00:00Z',
      },
    },
    '/api/v1/links': { body: [] },
    '/api/v1/pages': { body: [] },
    '/api/v1/weather': { status: 204 },
    '/api/v1/tempo': { status: 204 },
  }
}

/** A probe row carrying a three-point sparkline, whatever its kind. */
function probeWithSamples(id: string, name: string, kind: string) {
  return {
    id,
    name,
    kind,
    state: 'up',
    detail: null,
    lastCheckedAt: null,
    uptimePercent: 100,
    sparkline: [10, 12, 11],
    message: null,
  }
}

/**
 * The "30 days" cell of a probe's row. Columns: Status · Service · Detail · Uptime · 30 days ·
 * Checked, hence index 4. Queries are scoped to this cell because StatusChip renders an
 * aria-hidden lucide <svg> glyph of its own, so an svg anywhere in the row proves nothing.
 */
function sparklineCell(name: string) {
  return screen.getByText(name).closest('tr')!.querySelectorAll('td')[4]
}

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

describe('DashboardPage', () => {
  it('renders a region named after each non-empty probe group', async () => {
    stubFetch(statusWithASharedProbe)
    renderWithProviders(<DashboardPage />)

    expect(await screen.findByRole('region', { name: 'Hosts' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Storage' })).toBeInTheDocument()
  })

  it('a probe belonging to two groups appears in both of their regions', async () => {
    stubFetch(statusWithASharedProbe)
    renderWithProviders(<DashboardPage />)

    const hosts = await screen.findByRole('region', { name: 'Hosts' })
    const storage = screen.getByRole('region', { name: 'Storage' })

    expect(within(hosts).getByText('Shared device')).toBeInTheDocument()
    expect(within(storage).getByText('Shared device')).toBeInTheDocument()
  })

  it('the stat strip counts a probe shared by two groups once', async () => {
    stubFetch(statusWithASharedProbe)
    renderWithProviders(<DashboardPage />)

    await screen.findByRole('region', { name: 'Hosts' })

    // A textContent matcher, not a string: the values are their own elements so the down and
    // unstable counts can carry their status colours (critique F2), and `getByText`'s default only
    // reads a node's direct text. `<p>` only, so the ancestors that also contain it do not match.
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === 'P' &&
          /^1 up · 0 unstable · 0 down · 0 paused · 100\.00% uptime, 30 days$/.test(element.textContent ?? ''),
      ),
    ).toBeInTheDocument()
  })

  it('leads with a verdict line when everything is up', async () => {
    stubFetch(statusWithASharedProbe)
    renderWithProviders(<DashboardPage />)

    await screen.findByRole('region', { name: 'Hosts' })

    expect(screen.getByText('All 1 up')).toBeInTheDocument()
  })

  it('names each down probe in the verdict, linking to its row, and colours the down count', async () => {
    stubFetch({
      ...statusWithASharedProbe,
      '/api/v1/status': {
        body: {
          totals: { up: 1, unstable: 0, down: 1, unknown: 0, paused: 0, uptimePercent: 50 },
          probes: [
            { ...probeWithSamples('probe-nas', 'NAS', 'ping'), state: 'down', detail: 'ping: TimedOut' },
            probeWithSamples('probe-router', 'Router', 'http'),
          ],
          groups: [],
          ungroupedProbeIds: ['probe-router', 'probe-nas'],
          generatedAt: '2026-01-01T00:00:00Z',
        },
      },
    })
    renderWithProviders(<DashboardPage />)

    const verdict = await screen.findByText((_, element) => element?.tagName === 'P' && element.textContent === '1 down: NAS')
    const jump = within(verdict).getByRole('link', { name: 'NAS' })
    expect(jump).toHaveAttribute('href', '#probe-probe-nas')
    expect(document.getElementById('probe-row-ungrouped-probe-nas')).not.toBeNull()
    expect(screen.queryByText(/All \d+ up/)).not.toBeInTheDocument()

    // The stat strip's down value carries the down colour; the zero unstable value does not.
    const strip = screen.getByText((_, element) => element?.tagName === 'P' && (element.textContent ?? '').endsWith('uptime, 30 days'))
    expect(within(strip).getAllByText('1').find((node) => node.className.includes('text-down'))).toBeDefined()
    for (const zero of within(strip).getAllByText('0')) {
      expect(zero).not.toHaveClass('text-unstable')
    }

    // Plain words for the reader (critique F5): a ping timeout is "No reply", not "ping: TimedOut".
    expect(screen.getByText('No reply')).toHaveAttribute('title', 'ping: TimedOut')
  })

  it('renders every link opening in a new tab, without leaking a referrer', async () => {
    stubFetch({
      '/api/v1/status': { body: { totals: null, probes: [], groups: [], ungroupedProbeIds: [], generatedAt: '2026-01-01T00:00:00Z' } },
      '/api/v1/pages': { body: [] },
      '/api/v1/weather': { status: 204 },
      '/api/v1/tempo': { status: 204 },
      ...twoLinks,
    })
    renderWithProviders(<DashboardPage />)

    const nas = await screen.findByRole('link', { name: /NAS \(opens in a new tab\)/ })
    const router = screen.getByRole('link', { name: /Router \(opens in a new tab\)/ })

    for (const link of [nas, router]) {
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    }
  })

  it('shows no Pages section when there are zero published pages', async () => {
    stubFetch(statusWithASharedProbe)
    renderWithProviders(<DashboardPage />)

    await screen.findByRole('region', { name: 'Hosts' })

    expect(screen.queryByRole('region', { name: 'Pages' })).not.toBeInTheDocument()
  })

  it('renders a Pages section linking to each published page', async () => {
    stubFetch({
      '/api/v1/status': { body: { totals: null, probes: [], groups: [], ungroupedProbeIds: [], generatedAt: '2026-01-01T00:00:00Z' } },
      '/api/v1/links': { body: [] },
      '/api/v1/pages': { body: [{ slug: 'welcome', title: 'Welcome' }] },
      '/api/v1/weather': { status: 204 },
      '/api/v1/tempo': { status: 204 },
    })
    renderWithProviders(<DashboardPage />)

    const pages = await screen.findByRole('region', { name: 'Pages' })

    expect(within(pages).getByRole('link', { name: 'Welcome' })).toHaveAttribute('href', '/pages/welcome')
  })

  it('shows the empty-state sentence and a link to the admin form when unconfigured', async () => {
    stubFetch(statusWithASharedProbe)
    renderWithProviders(<DashboardPage />)

    const weather = await screen.findByRole('region', { name: 'Weather' })

    expect(await within(weather).findByText(/No weather location yet/)).toBeInTheDocument()
    expect(within(weather).getByRole('link', { name: 'Weather' })).toHaveAttribute('href', '/admin/weather')
  })

  it('renders the current conditions, temperature and each forecast row as visible text', async () => {
    stubFetch({
      ...statusWithASharedProbe,
      '/api/v1/weather': {
        body: {
          place: 'Test location',
          units: 'metric',
          current: { temperature: 18.4, apparentTemperature: 17.2, windSpeed: 12.1, condition: 'clear', isDay: true },
          today: day('2026-01-01', 'clear', 20, 12),
          forecast: [
            day('2026-01-02', 'partlyCloudy', 19, 11),
            day('2026-01-03', 'clear', 21, 12),
            day('2026-01-04', 'rain', 16, 9),
          ],
          hourly: [],
          warnings: [],
          fetchedAt: '2026-01-01T00:00:00Z',
          stale: false,
        },
      },
    })
    renderWithProviders(<DashboardPage />)

    const weather = await screen.findByRole('region', { name: 'Weather · Test location' })

    expect(within(weather).getByText(/18°C/)).toBeInTheDocument()
    // The condition word is visible text beside the icon, not only inside its aria-hidden SVG —
    // matched with a regex rather than an exact string, since it sits alongside other text
    // (the temperature, the day) within the same element.
    expect(within(weather).getAllByText(/Clear/).length).toBeGreaterThan(0)
    expect(within(weather).getByText(/Partly cloudy/)).toBeInTheDocument()
    expect(within(weather).getByText(/Rain/)).toBeInTheDocument()
    expect(within(weather).getByText(/19° \/ 11°/)).toBeInTheDocument()
    expect(within(weather).getByText(/16° \/ 9°/)).toBeInTheDocument()
    expect(within(weather).getByRole('link', { name: 'Open-Meteo.com' })).toHaveAttribute(
      'href',
      'https://open-meteo.com/',
    )
  })

  it("shows today's high and low, which the current temperature cannot give", async () => {
    stubFetch({ ...statusWithASharedProbe, '/api/v1/weather': { body: loadedWeather } })
    renderWithProviders(<DashboardPage />)

    const weather = await screen.findByRole('region', { name: 'Weather · Test location' })

    // One high/low format everywhere, no unit symbol: the 18°C beside it carries it (critique F12).
    expect(within(weather).getByText(/20° \/ 12°/)).toBeInTheDocument()
  })

  it('links the widget to the full weather page, leaving the attribution outside the link', async () => {
    stubFetch({ ...statusWithASharedProbe, '/api/v1/weather': { body: loadedWeather } })
    renderWithProviders(<DashboardPage />)

    const weather = await screen.findByRole('region', { name: 'Weather · Test location' })

    const link = within(weather).getByRole('link', { name: 'Weather for Test location, full forecast' })
    expect(link).toHaveAttribute('href', '/weather')

    // The Open-Meteo credit is a sibling, not a descendant: nested anchors are invalid HTML
    // and the credit has to stay independently reachable.
    expect(link).not.toContainElement(within(weather).getByRole('link', { name: 'Open-Meteo.com' }))
  })

  it('shows only three forecast rows even though the payload carries seven', async () => {
    stubFetch({
      ...statusWithASharedProbe,
      '/api/v1/weather': {
        body: {
          ...loadedWeather,
          forecast: [
            day('2026-01-02', 'partlyCloudy', 19, 11),
            day('2026-01-03', 'clear', 21, 12),
            day('2026-01-04', 'rain', 16, 9),
            day('2026-01-05', 'clear', 20, 10),
            day('2026-01-06', 'cloudy', 17, 9),
            day('2026-01-07', 'clear', 18, 10),
            day('2026-01-08', 'drizzle', 15, 8),
          ],
        },
      },
    })
    renderWithProviders(<DashboardPage />)

    const weather = await screen.findByRole('region', { name: 'Weather · Test location' })

    expect(within(weather).getAllByRole('listitem')).toHaveLength(3)
  })

  it('shows an unavailable message on a 503 problem response', async () => {
    stubFetch({
      ...statusWithASharedProbe,
      '/api/v1/weather': {
        status: 503,
        body: { title: 'Weather unavailable', detail: 'No recent answer is available.' },
      },
    })
    renderWithProviders(<DashboardPage />)

    const weather = await screen.findByRole('region', { name: 'Weather' })

    expect(await within(weather).findByText('Weather is temporarily unavailable.')).toBeInTheDocument()
  })

  it('sections start expanded and say so', async () => {
    stubFetch(statusWithASharedProbe)
    renderWithProviders(<DashboardPage />)

    const hosts = await screen.findByRole('region', { name: 'Hosts' })

    expect(screen.getByRole('button', { name: 'Hosts' })).toHaveAttribute('aria-expanded', 'true')
    expect(within(hosts).getByText('Shared device')).toBeVisible()
  })

  it('clicking a heading collapses it and writes the choice, per-section', async () => {
    const user = userEvent.setup()
    stubFetch(statusWithASharedProbe)
    renderWithProviders(<DashboardPage />)

    await screen.findByRole('region', { name: 'Hosts' })
    await user.click(screen.getByRole('button', { name: 'Hosts' }))

    const hosts = screen.getByRole('region', { name: 'Hosts' })
    expect(within(hosts).getByText('Shared device')).not.toBeVisible()
    expect(screen.getByRole('button', { name: 'Hosts' })).toHaveAttribute('aria-expanded', 'false')
    expect(window.localStorage.getItem(COLLAPSED_SECTIONS_STORAGE_KEY)).toBe('["group-hosts"]')

    const storage = screen.getByRole('region', { name: 'Storage' })
    expect(within(storage).getByText('Shared device')).toBeVisible()
  })

  it('a stored id collapses a section on first paint, with its summary', async () => {
    writeCollapsedSections(['group-hosts'])
    stubFetch(statusWithASharedProbe)
    renderWithProviders(<DashboardPage />)

    await screen.findByRole('region', { name: 'Storage' })

    const hosts = screen.getByRole('region', { name: 'Hosts' })
    expect(screen.getByRole('button', { name: 'Hosts' })).toHaveAttribute('aria-expanded', 'false')
    expect(within(hosts).getByText('1 up')).toBeVisible()
  })

  /** The level-2 headings in document order — the same shape the e2e suite's `toHaveText` uses. */
  function headingOrder(): (string | null)[] {
    return screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
  }

  it('shows no ungrouped section when every probe belongs to a group', async () => {
    stubFetch(statusWithASharedProbe)
    renderWithProviders(<DashboardPage />)

    await screen.findByRole('region', { name: 'Hosts' })

    expect(screen.queryByRole('region', { name: 'Other' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Storage' })).toBeInTheDocument()
  })

  it('a bare install still shows Services and where an administrator fixes it', async () => {
    stubFetch({
      '/api/v1/status': { body: { totals: null, probes: [], groups: [], ungroupedProbeIds: [], generatedAt: '2026-01-01T00:00:00Z' } },
      '/api/v1/links': { body: [] },
      '/api/v1/pages': { body: [] },
      '/api/v1/weather': { status: 204 },
      '/api/v1/tempo': { status: 204 },
    })
    renderWithProviders(<DashboardPage />)

    const services = await screen.findByRole('region', { name: 'Services' })

    expect(within(services).getByText(/No probes yet/)).toBeVisible()
    expect(within(services).getByRole('link', { name: 'Admin → Probes' })).toHaveAttribute('href', '/admin/probes')
  })

  it('the move controls appear only in arrange mode', async () => {
    const user = userEvent.setup()
    stubFetch(statusWithASharedProbe)
    renderWithProviders(<DashboardPage />)
    await screen.findByRole('region', { name: 'Hosts' })

    expect(screen.queryByRole('button', { name: 'Move Hosts up' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Reorder sections' }))
    expect(screen.getByRole('button', { name: 'Move Hosts up' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('button', { name: 'Move Hosts up' })).not.toBeInTheDocument()
  })

  it('moving Weather up reorders the sections and writes the whole known order', async () => {
    const user = userEvent.setup()
    stubFetch(statusWithASharedProbe)
    renderWithProviders(<DashboardPage />)
    await screen.findByRole('region', { name: 'Hosts' })

    expect(headingOrder()).toEqual(['Hosts', 'Storage', 'Links', 'Weather'])

    await user.click(screen.getByRole('button', { name: 'Reorder sections' }))
    await user.click(screen.getByRole('button', { name: 'Move Weather up' }))

    expect(headingOrder()).toEqual(['Hosts', 'Storage', 'Weather', 'Links'])
    // 'tempo' (the module answers 204), 'ungrouped' and 'pages' render nothing here, and they keep their own indices in storage —
    // a swap exchanges two ids and touches no others (lib/section-order.ts).
    expect(window.localStorage.getItem(SECTION_ORDER_STORAGE_KEY)).toBe(
      '["tempo","group-hosts","group-storage","ungrouped","weather","pages","links"]',
    )
  })

  it('a stored order arranges the sections on first paint', async () => {
    writeSectionOrder(['weather', 'links', 'group-storage', 'group-hosts'])
    stubFetch(statusWithASharedProbe)
    renderWithProviders(<DashboardPage />)

    await screen.findByRole('region', { name: 'Hosts' })

    expect(headingOrder()).toEqual(['Weather', 'Links', 'Storage', 'Hosts'])
  })

  it('Reset order restores the natural order and removes the key', async () => {
    const user = userEvent.setup()
    writeSectionOrder(['weather', 'links', 'group-storage', 'group-hosts'])
    stubFetch(statusWithASharedProbe)
    renderWithProviders(<DashboardPage />)
    await screen.findByRole('region', { name: 'Hosts' })

    await user.click(screen.getByRole('button', { name: 'Reorder sections' }))
    await user.click(screen.getByRole('button', { name: 'Reset order' }))

    expect(headingOrder()).toEqual(['Hosts', 'Storage', 'Links', 'Weather'])
    expect(window.localStorage.getItem(SECTION_ORDER_STORAGE_KEY)).toBeNull()
  })

  it('moving a section back where it came from removes the key rather than storing the natural order', async () => {
    const user = userEvent.setup()
    stubFetch(statusWithASharedProbe)
    renderWithProviders(<DashboardPage />)
    await screen.findByRole('region', { name: 'Hosts' })

    await user.click(screen.getByRole('button', { name: 'Reorder sections' }))
    await user.click(screen.getByRole('button', { name: 'Move Weather up' }))
    await user.click(screen.getByRole('button', { name: 'Move Weather down' }))

    expect(headingOrder()).toEqual(['Hosts', 'Storage', 'Links', 'Weather'])
    expect(window.localStorage.getItem(SECTION_ORDER_STORAGE_KEY)).toBeNull()
  })

  it('the first section cannot move up and the last cannot move down', async () => {
    const user = userEvent.setup()
    stubFetch(statusWithASharedProbe)
    renderWithProviders(<DashboardPage />)
    await screen.findByRole('region', { name: 'Hosts' })

    await user.click(screen.getByRole('button', { name: 'Reorder sections' }))

    expect(screen.getByRole('button', { name: 'Move Hosts up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Hosts down' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Move Weather down' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Weather up' })).toBeEnabled()
  })

  it('entering arrange mode on its own writes nothing', async () => {
    const user = userEvent.setup()
    stubFetch(statusWithASharedProbe)
    renderWithProviders(<DashboardPage />)
    await screen.findByRole('region', { name: 'Hosts' })

    await user.click(screen.getByRole('button', { name: 'Reorder sections' }))

    expect(window.localStorage.getItem(SECTION_ORDER_STORAGE_KEY)).toBeNull()
    // Nothing to reset yet, so the control says so rather than pretending.
    expect(screen.getByRole('button', { name: 'Reset order' })).toBeDisabled()
  })

  it("the Weather move button is named for the section, not for the configured place", async () => {
    const user = userEvent.setup()
    stubFetch({
      ...statusWithASharedProbe,
      '/api/v1/weather': {
        body: { ...loadedWeather, forecast: [day('2026-01-02', 'clear', 19, 11)] },
      },
    })
    renderWithProviders(<DashboardPage />)
    await screen.findByRole('region', { name: 'Weather · Test location' })

    await user.click(screen.getByRole('button', { name: 'Reorder sections' }))

    expect(screen.getByRole('button', { name: 'Move Weather up' })).toBeInTheDocument()
  })

  it('collapse and order are remembered independently', async () => {
    const user = userEvent.setup()
    stubFetch(statusWithASharedProbe)
    renderWithProviders(<DashboardPage />)
    await screen.findByRole('region', { name: 'Hosts' })

    await user.click(screen.getByRole('button', { name: 'Hosts' }))
    await user.click(screen.getByRole('button', { name: 'Reorder sections' }))
    await user.click(screen.getByRole('button', { name: 'Move Weather up' }))

    // Two keys, two lifetimes: the whole reason plan 019 did not widen plan 018's value.
    expect(window.localStorage.getItem(COLLAPSED_SECTIONS_STORAGE_KEY)).toBe('["group-hosts"]')
    expect(window.localStorage.getItem(SECTION_ORDER_STORAGE_KEY)).not.toBeNull()

    await user.click(screen.getByRole('button', { name: 'Hosts' }))

    expect(window.localStorage.getItem(COLLAPSED_SECTIONS_STORAGE_KEY)).toBeNull()
    expect(window.localStorage.getItem(SECTION_ORDER_STORAGE_KEY)).not.toBeNull()
  })

  it('a message probe reads in the reporter vocabulary and shows a reader-visible body', async () => {
    stubFetch(statusWithAMessageProbe({ status: 'success', overdue: false, body: 'NAS array healthy, 0 errors' }))

    renderWithProviders(<DashboardPage />)

    expect(await screen.findByText('Clockmaster backup')).toBeInTheDocument()
    expect(screen.getByText('Succeeded')).toBeInTheDocument()
    expect(screen.getByText('NAS array healthy, 0 errors')).toBeInTheDocument()
  })

  it('a reporter that claimed nothing reads Reported rather than Succeeded', async () => {
    stubFetch(statusWithAMessageProbe({ status: 'none', overdue: false, body: null }))

    renderWithProviders(<DashboardPage />)

    expect(await screen.findByText('Reported')).toBeInTheDocument()
  })

  it('an overdue reporter reads Overdue rather than Failed', async () => {
    // A backup that never ran is a different fact from one that ran and failed, and it is the one
    // a reader wants first.
    stubFetch(statusWithAMessageProbe({ status: 'success', overdue: true, body: null }))

    renderWithProviders(<DashboardPage />)

    expect(await screen.findByText('Overdue')).toBeInTheDocument()
  })

  it('an administrator-only reporter contributes no body to the row', async () => {
    stubFetch(statusWithAMessageProbe({ status: 'success', overdue: false, body: null }))

    renderWithProviders(<DashboardPage />)

    expect(await screen.findByText('message: success, reported 2026-10-01 04:30Z')).toBeInTheDocument()
    expect(screen.queryByText(/NAS array/)).not.toBeInTheDocument()
  })

  it('draws a sparkline for ping and http probes and none for other kinds', async () => {
    stubFetch({
      '/api/v1/status': {
        body: {
          totals: { up: 3, unstable: 0, down: 0, unknown: 0, paused: 0, uptimePercent: 100 },
          probes: [
            probeWithSamples('probe-ping', 'Router', 'ping'),
            probeWithSamples('probe-http', 'Nextcloud', 'http'),
            // The server never sends samples for an SMB probe; this pins the client-side gate.
            probeWithSamples('probe-smb', 'NAS share', 'smb'),
          ],
          groups: [],
          ungroupedProbeIds: ['probe-ping', 'probe-http', 'probe-smb'],
          generatedAt: '2026-01-01T00:00:00Z',
        },
      },
      '/api/v1/links': { body: [] },
      '/api/v1/pages': { body: [] },
      '/api/v1/weather': { status: 204 },
      '/api/v1/tempo': { status: 204 },
    })

    renderWithProviders(<DashboardPage />)

    expect(await screen.findByText('Router')).toBeInTheDocument()
    expect(sparklineCell('Router').querySelector('svg')).not.toBeNull()
    expect(sparklineCell('Nextcloud').querySelector('svg')).not.toBeNull()
    expect(sparklineCell('NAS share').querySelector('svg')).toBeNull()
  })

  it("links each probe's name to its own page", async () => {
    stubFetch(statusWithASharedProbe)

    renderWithProviders(<DashboardPage />)

    const [link] = await screen.findAllByRole('link', { name: 'Shared device' })
    expect(link).toHaveAttribute('href', '/probes/probe-1')
  })
})
