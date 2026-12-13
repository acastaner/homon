import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { AdminTempoPage } from '@/pages/admin-tempo-page'
import { renderWithProviders } from '@/test/render'
import { stubFetch } from '@/test/fetch'

const SETTINGS = '/api/v1/tempo/settings'
const FETCH = '/api/v1/tempo/fetch'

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
    stubFetch({ [SETTINGS]: { body: FRESH } })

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
    stubFetch({ [SETTINGS]: { body: SUCCEEDED } })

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
    stubFetch({
      [SETTINGS]: { body: { ...SUCCEEDED, lastFetch: { ...SUCCEEDED.lastFetch, tomorrow: null } } },
    })

    renderWithProviders(<AdminTempoPage />)

    const region = screen.getByRole('region', { name: 'Last fetch' })
    expect(await within(region).findByText(/Today/)).toHaveTextContent(/Today\s*Blue\s*·\s*Tomorrow\s*not announced yet/)
  })

  // AC-47
  it('AC-47 a failed last fetch reads as a failure and shows the reason', async () => {
    stubFetch({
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
    stubFetch({ [SETTINGS]: { body: FRESH } })

    renderWithProviders(<AdminTempoPage />)

    const region = screen.getByRole('region', { name: 'Last fetch' })
    expect(await within(region).findByText(/No fetch yet/)).toBeInTheDocument()
    expect(within(region).queryByRole('list')).not.toBeInTheDocument()
  })

  // AC-49
  it('AC-49 the form has the switch and the colour group, reflecting the loaded settings', async () => {
    stubFetch({ [SETTINGS]: { body: SUCCEEDED } })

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
    const calls = stubFetch({ [SETTINGS]: { body: FRESH } })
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
    const calls = stubFetch({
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
    stubFetch({ [SETTINGS]: { body: FRESH } })

    renderWithProviders(<AdminTempoPage />)

    await screen.findByText(/No fetch yet/)
    expect(screen.getByRole('button', { name: 'Fetch now' })).toBeDisabled()
  })

  // AC-53
  it('AC-53 a failed save shows an alert', async () => {
    stubFetch({
      [`GET ${SETTINGS}`]: { body: FRESH },
      [`PUT ${SETTINGS}`]: { status: 500 },
    })
    const user = userEvent.setup()

    renderWithProviders(<AdminTempoPage />)

    await screen.findByText(/No fetch yet/)
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not save/)
  })
})
