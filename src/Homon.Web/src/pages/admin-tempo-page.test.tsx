import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { AdminTempoPage } from '@/pages/admin-tempo-page'
import { renderWithProviders } from '@/test/render'
import { stubFetch } from '@/test/fetch'

const SETTINGS = '/api/v1/tempo/settings'
const FETCH = '/api/v1/tempo/fetch'
const ALERT_SETTINGS = '/api/v1/alerts/settings'

const ALERTS_ON = {
  isEnabled: true,
  hasApiKey: true,
  fromAddress: 'alerts@example.test',
  fromName: 'Homon',
  recipients: ['a@example.test'],
  updatedAt: '2026-10-01T08:00:00Z',
}

const ALERTS_OFF = { ...ALERTS_ON, isEnabled: false }

const NOTICE = 'Alert emails are off, so nothing will be sent. Turn them on under Admin → Alerts.'

/**
 * The page also reads the alert settings (#31), and stubFetch fails on an undeclared path, so every
 * test answers that route: alert emails on (no notice) unless the test says otherwise.
 */
function stubPage(routes: Parameters<typeof stubFetch>[0]) {
  return stubFetch({ [ALERT_SETTINGS]: { body: ALERTS_ON }, ...routes })
}

const FRESH = { isEnabled: false, alertColours: ['red', 'white'], lastFetch: null }

const SUCCEEDED = {
  isEnabled: true,
  alertColours: ['red', 'white'],
  lastFetch: { at: '2026-12-13T09:45:00+00:00', succeeded: true, detail: null, today: 'blue', tomorrow: 'red' },
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AdminTempoPage', () => {
  // AC-45
  it('AC-45 renders the h1, the drawn description and a Fetch now button', async () => {
    stubPage({ [SETTINGS]: { body: FRESH } })

    renderWithProviders(<AdminTempoPage />)

    expect(screen.getByRole('heading', { level: 1, name: 'Tempo' })).toBeInTheDocument()
    expect(
      screen.getByText(
        'The EDF Tempo tariff colour, for households on that contract. Off by default; when off, the dashboard shows nothing.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Fetch now' })).toBeInTheDocument()
  })

  // AC-46
  it('AC-46 a successful last fetch shows an OK chip, the time marked Paris, and what it said', async () => {
    stubPage({ [SETTINGS]: { body: SUCCEEDED } })

    renderWithProviders(<AdminTempoPage />)

    const region = screen.getByRole('region', { name: 'Last fetch' })
    expect(await within(region).findByText('OK')).toBeInTheDocument()
    const time = region.querySelector('time')
    expect(time).toHaveAttribute('dateTime', '2026-12-13T09:45:00+00:00')
    expect(within(region).getByText('Paris')).toBeInTheDocument()
    expect(within(region).getByText(/Today/)).toHaveTextContent(/Today\s*Blue\s*·\s*Tomorrow\s*Red/)
  })

  // AC-46: tomorrow not announced yet is said in words, never as a colour.
  it('AC-46 an unannounced tomorrow reads "not announced yet"', async () => {
    stubPage({
      [SETTINGS]: { body: { ...SUCCEEDED, lastFetch: { ...SUCCEEDED.lastFetch, tomorrow: null } } },
    })

    renderWithProviders(<AdminTempoPage />)

    const region = screen.getByRole('region', { name: 'Last fetch' })
    expect(await within(region).findByText(/Today/)).toHaveTextContent(/Today\s*Blue\s*·\s*Tomorrow\s*not announced yet/)
  })

  // AC-47
  it('AC-47 a failed last fetch reads as a failure and shows the reason', async () => {
    stubPage({
      [SETTINGS]: {
        body: {
          ...SUCCEEDED,
          lastFetch: {
            at: '2026-12-13T09:45:00+00:00',
            succeeded: false,
            detail: 'The Tempo provider answered HTTP 500.',
            today: null,
            tomorrow: null,
          },
        },
      },
    })

    renderWithProviders(<AdminTempoPage />)

    const region = screen.getByRole('region', { name: 'Last fetch' })
    expect(await within(region).findByText('Failed')).toBeInTheDocument()
    expect(within(region).getByText('The Tempo provider answered HTTP 500.')).toBeInTheDocument()
    expect(within(region).queryByText('OK')).not.toBeInTheDocument()
  })

  // AC-48
  it('AC-48 with no fetch yet the region shows an empty-state line, not an empty table', async () => {
    stubPage({ [SETTINGS]: { body: FRESH } })

    renderWithProviders(<AdminTempoPage />)

    const region = screen.getByRole('region', { name: 'Last fetch' })
    expect(await within(region).findByText(/No fetch yet/)).toBeInTheDocument()
    expect(within(region).queryByRole('list')).not.toBeInTheDocument()
  })

  // AC-49
  it('AC-49 the form has the switch and the colour group, reflecting the loaded settings', async () => {
    stubPage({ [SETTINGS]: { body: SUCCEEDED } })

    renderWithProviders(<AdminTempoPage />)

    const toggle = screen.getByRole('switch', { name: 'Show Tempo on the dashboard' })
    await waitFor(() => expect(toggle).toBeChecked())

    const group = screen.getByRole('group', { name: 'Email me when tomorrow is' })
    expect(within(group).getByRole('checkbox', { name: 'Red' })).toBeChecked()
    expect(within(group).getByRole('checkbox', { name: 'White' })).toBeChecked()
    expect(within(group).getByRole('checkbox', { name: 'Blue' })).not.toBeChecked()
  })

  // AC-50
  it('AC-50 toggling on, ticking Blue and saving sends the exact PUT body', async () => {
    const calls = stubPage({ [SETTINGS]: { body: FRESH } })
    const user = userEvent.setup()

    renderWithProviders(<AdminTempoPage />)

    const toggle = screen.getByRole('switch', { name: 'Show Tempo on the dashboard' })
    await waitFor(() => expect(within(screen.getByRole('group')).getByRole('checkbox', { name: 'Red' })).toBeChecked())

    await user.click(toggle)
    await user.click(screen.getByRole('checkbox', { name: 'Blue' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(calls.some((call) => call.init?.method === 'PUT')).toBe(true))
    const put = calls.find((call) => call.init?.method === 'PUT')!
    expect(put.path).toBe(SETTINGS)
    expect(JSON.parse(put.init!.body as string)).toEqual({ isEnabled: true, alertColours: ['red', 'white', 'blue'] })
  })

  // AC-51
  it('AC-51 Fetch now posts a JSON body, and a 409 shows its detail in an alert', async () => {
    const calls = stubPage({
      [SETTINGS]: { body: SUCCEEDED },
      [FETCH]: {
        status: 409,
        body: { title: 'A fetch is already running', detail: 'Homon is fetching the Tempo days right now.' },
      },
    })
    const user = userEvent.setup()

    renderWithProviders(<AdminTempoPage />)

    const button = screen.getByRole('button', { name: 'Fetch now' })
    await waitFor(() => expect(button).toBeEnabled())
    await user.click(button)

    expect(await screen.findByRole('alert')).toHaveTextContent('Homon is fetching the Tempo days right now.')
    const post = calls.find((call) => call.path === FETCH)!
    expect(post.init?.method).toBe('POST')
    expect(post.init?.body).toBe('{}')
  })

  // AC-52
  it('AC-52 Fetch now is disabled while the saved settings say off', async () => {
    stubPage({ [SETTINGS]: { body: FRESH } })

    renderWithProviders(<AdminTempoPage />)

    await screen.findByText(/No fetch yet/)
    expect(screen.getByRole('button', { name: 'Fetch now' })).toBeDisabled()
    // Critique F35: and says why, tied to the button.
    expect(screen.getByRole('button', { name: 'Fetch now' })).toHaveAccessibleDescription('Switch Tempo on and save to fetch.')
    expect(screen.getByText(/Applies once Tempo is switched on\./)).toBeInTheDocument()
  })

  // AC-53
  it('AC-53 a failed save shows an alert', async () => {
    stubPage({
      [`GET ${SETTINGS}`]: { body: FRESH },
      [`PUT ${SETTINGS}`]: { status: 500 },
    })
    const user = userEvent.setup()

    renderWithProviders(<AdminTempoPage />)

    await screen.findByText(/No fetch yet/)
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not save/)
  })
  // AC-27 (#31)
  it('AC-27 with alert emails off, the notice says nothing will be sent and links to Alerts', async () => {
    stubPage({ [SETTINGS]: { body: SUCCEEDED }, [ALERT_SETTINGS]: { body: ALERTS_OFF } })

    renderWithProviders(<AdminTempoPage />)

    const notice = await screen.findByText((_, element) => element?.tagName === 'P' && element.textContent === NOTICE)
    const link = within(notice).getByRole('link', { name: 'Alerts' })
    expect(link).toHaveAttribute('href', '/admin/alerts')
    // Inside the Settings form, after the colour fieldset and before Save, as drawn.
    const form = screen.getByRole('form', { name: 'Settings' })
    expect(form).toContainElement(notice)
    const fieldset = within(form).getByRole('group', { name: 'Email me when tomorrow is' })
    const save = within(form).getByRole('button', { name: 'Save' })
    expect(fieldset.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(notice.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  // AC-28 (#31)
  it('AC-28 with alert emails on, there is no notice', async () => {
    const calls = stubPage({ [SETTINGS]: { body: SUCCEEDED } })

    renderWithProviders(<AdminTempoPage />)

    await screen.findByText('OK')
    await waitFor(() => expect(calls.some((call) => call.path === ALERT_SETTINGS)).toBe(true))
    expect(screen.queryByText(/Alert emails are off/)).not.toBeInTheDocument()
  })

  // AC-29 (#31): still loading.
  it('AC-29 while the alert settings are still loading, there is no notice', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
        if (path === ALERT_SETTINGS) {
          return new Promise<Response>(() => {})
        }

        return new Response(JSON.stringify(SUCCEEDED), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }),
    )

    renderWithProviders(<AdminTempoPage />)

    await screen.findByText('OK')
    expect(screen.queryByText(/Alert emails are off/)).not.toBeInTheDocument()
  })

  // AC-29 (#31): failed to load.
  it('AC-29 after the alert settings fail to load, there is no notice', async () => {
    const calls = stubPage({ [SETTINGS]: { body: SUCCEEDED }, [ALERT_SETTINGS]: { status: 500 } })

    renderWithProviders(<AdminTempoPage />)

    await screen.findByText('OK')
    await waitFor(() => expect(calls.some((call) => call.path === ALERT_SETTINGS)).toBe(true))
    expect(screen.queryByText(/Alert emails are off/)).not.toBeInTheDocument()
  })

  // AC-30 (#31): ordinary page text, not announced on every load.
  it('AC-30 the notice is not a live region', async () => {
    stubPage({ [SETTINGS]: { body: SUCCEEDED }, [ALERT_SETTINGS]: { body: ALERTS_OFF } })

    renderWithProviders(<AdminTempoPage />)

    const notice = await screen.findByText((_, element) => element?.tagName === 'P' && element.textContent === NOTICE)
    expect(notice).not.toHaveAttribute('role')
    expect(notice).not.toHaveAttribute('aria-live')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(within(screen.getByRole('form', { name: 'Settings' })).queryByRole('alert')).not.toBeInTheDocument()
  })
})
