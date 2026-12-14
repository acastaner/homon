import { describe, expect, it, vi, afterEach } from 'vitest'
import { screen, within } from '@testing-library/react'

import { AdminHomePage } from '@/pages/admin-home-page'
import { renderWithProviders } from '@/test/render'
import { stubFetch } from '@/test/fetch'

const SECTION_NAMES = ['Probes', 'Probe groups', 'Reporters', 'Alerts', 'Links', 'Pages', 'Weather', 'Tempo', 'API keys']

const probe = {
  id: 'probe-1',
  name: 'NAS',
  host: 'nas.invalid',
  kind: 'ping',
  pollIntervalSeconds: 60,
  failureThreshold: 2,
  isPaused: false,
  position: 0,
  status: 'down',
  lastDetail: null,
  lastCheckedAt: null,
  groupIds: [],
  http: null,
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AdminHomePage', () => {
  it('links to every section by its plain name and summarises the probes that are down', async () => {
    stubFetch({
      '/api/v1/probes': { body: [probe] },
      '/api/v1/probe-groups': { body: [] },
      '/api/v1/reporters': { body: [] },
      '/api/v1/links': { body: [] },
      '/api/v1/admin/pages': { body: [] },
      '/api/v1/weather/settings': { status: 204 },
      '/api/v1/api-keys': { body: [] },
      '/api/v1/alerts/settings': {
        body: { isEnabled: false, hasApiKey: false, fromAddress: '', fromName: 'Homon', recipients: [], updatedAt: null },
      },
      '/api/v1/tempo/settings': { body: { isEnabled: false, alertColours: ['red', 'white'], lastFetch: null } },
      '/api/v1/auth/session': { body: { kind: 'administrator', name: 'admin@home.invalid', scope: null } },
    })

    renderWithProviders(<AdminHomePage />)

    // Critique F20: the address left the banner and is said here instead.
    expect(await screen.findByText('admin@home.invalid')).toBeInTheDocument()
    expect(screen.getByText(/Signed in as/)).toBeInTheDocument()

    const nav = screen.getByRole('navigation', { name: 'Admin sections' })

    // The summaries sit outside the <a>, so each name is exactly the section's own.
    for (const name of SECTION_NAMES) {
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument()
    }

    expect(await within(nav).findByText('1 down')).toBeInTheDocument()
    expect(within(nav).getByText('1 probe')).toBeInTheDocument()
  })

  it('still renders every link when every list fails', async () => {
    stubFetch({
      '/api/v1/probes': { status: 500 },
      '/api/v1/probe-groups': { status: 500 },
      '/api/v1/reporters': { status: 500 },
      '/api/v1/links': { status: 500 },
      '/api/v1/admin/pages': { status: 500 },
      '/api/v1/weather/settings': { status: 500 },
      '/api/v1/api-keys': { status: 500 },
      '/api/v1/alerts/settings': { status: 500 },
      '/api/v1/tempo/settings': { status: 500 },
    })

    renderWithProviders(<AdminHomePage />)

    const nav = screen.getByRole('navigation', { name: 'Admin sections' })

    for (const name of SECTION_NAMES) {
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument()
    }
  })

  // AC-54: the way in to Tempo is the Content table's row after Weather (OQ-1), named plainly.
  it('AC-54 links to /admin/tempo by the plain name Tempo, after Weather, with an On/Off summary', async () => {
    stubFetch({
      '/api/v1/probes': { body: [] },
      '/api/v1/probe-groups': { body: [] },
      '/api/v1/reporters': { body: [] },
      '/api/v1/links': { body: [] },
      '/api/v1/admin/pages': { body: [] },
      '/api/v1/weather/settings': { status: 204 },
      '/api/v1/api-keys': { body: [] },
      '/api/v1/alerts/settings': { status: 500 },
      '/api/v1/tempo/settings': { body: { isEnabled: true, alertColours: ['red'], lastFetch: null } },
    })

    renderWithProviders(<AdminHomePage />)

    const content = screen.getByRole('region', { name: 'Content' })
    const tempo = within(content).getByRole('link', { name: 'Tempo' })
    expect(tempo).toHaveAttribute('href', '/admin/tempo')

    const names = within(content)
      .getAllByRole('link')
      .map((link) => link.textContent)
    expect(names.indexOf('Tempo')).toBe(names.indexOf('Weather') + 1)
    expect(await within(content).findByText('On')).toBeInTheDocument()
  })
})
