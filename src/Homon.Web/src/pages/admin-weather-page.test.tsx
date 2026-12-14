import { describe, expect, it, vi, afterEach } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { AdminWeatherPage, describeCoordinates } from '@/pages/admin-weather-page'
import { renderWithProviders } from '@/test/render'
import { stubFetch } from '@/test/fetch'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AdminWeatherPage', () => {
  it('submitting valid fields issues PUT /weather/settings with the parsed numeric body', async () => {
    const calls = stubFetch({
      '/api/v1/weather/settings': { status: 204 },
    })
    const user = userEvent.setup()

    renderWithProviders(<AdminWeatherPage />)

    await waitFor(() => expect(screen.getByLabelText('Latitude')).toBeInTheDocument())

    await user.type(screen.getByLabelText('Latitude'), '51.5')
    await user.type(screen.getByLabelText('Longitude'), '-0.12')
    await user.type(screen.getByLabelText('Place (optional)'), 'Test location')
    await user.selectOptions(screen.getByLabelText('Units'), 'imperial')
    await user.click(screen.getByRole('button', { name: 'Save location' }))

    await waitFor(() =>
      expect(calls.some((call) => call.path === '/api/v1/weather/settings' && call.init?.method === 'PUT')).toBe(
        true,
      ),
    )

    const put = calls.find((call) => call.path === '/api/v1/weather/settings' && call.init?.method === 'PUT')
    expect(JSON.parse(String(put?.init?.body))).toEqual({
      latitude: 51.5,
      longitude: -0.12,
      place: 'Test location',
      units: 'imperial',
    })
  })

  it('shows "Remove location" only once a location exists, asks first, then issues DELETE with an empty body', async () => {
    const calls = stubFetch({
      '/api/v1/weather/settings': {
        body: { latitude: 51.5, longitude: -0.12, place: 'Test location', units: 'metric' },
      },
    })
    const user = userEvent.setup()

    renderWithProviders(<AdminWeatherPage />)

    const removeButton = await screen.findByRole('button', { name: 'Remove location' })

    await user.click(removeButton)
    await user.click(screen.getByRole('button', { name: 'Confirm remove location' }))

    await waitFor(() =>
      expect(calls.some((call) => call.path === '/api/v1/weather/settings' && call.init?.method === 'DELETE')).toBe(
        true,
      ),
    )

    const deleteCall = calls.find((call) => call.path === '/api/v1/weather/settings' && call.init?.method === 'DELETE')
    expect(deleteCall?.init?.body).toBe('{}')
  })

  it('does not show "Remove location" before any settings exist', async () => {
    stubFetch({ '/api/v1/weather/settings': { status: 204 } })

    renderWithProviders(<AdminWeatherPage />)

    await waitFor(() => expect(screen.getByLabelText('Latitude')).toBeInTheDocument())

    expect(screen.queryByRole('button', { name: 'Remove location' })).not.toBeInTheDocument()
  })

  it('reads the typed coordinates back with their hemispheres and a map to check them on', async () => {
    stubFetch({ '/api/v1/weather/settings': { status: 204 } })
    const user = userEvent.setup()

    renderWithProviders(<AdminWeatherPage />)

    await waitFor(() => expect(screen.getByLabelText('Latitude')).toBeInTheDocument())
    expect(screen.queryByText('Reads as')).not.toBeInTheDocument()

    // Lyon's coordinates the wrong way round: both valid, and the readback is what shows it.
    await user.type(screen.getByLabelText('Latitude'), '4.8357')
    await user.type(screen.getByLabelText('Longitude'), '45.764')

    expect(screen.getByText('4.8357° N, 45.7640° E')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Check it on a map' })).toHaveAttribute(
      'href',
      'https://www.openstreetmap.org/?mlat=4.8357&mlon=45.764#map=11/4.8357/45.764',
    )
  })
})

describe('describeCoordinates', () => {
  it('names the hemispheres and refuses what is out of range or not a number', () => {
    expect(describeCoordinates('-33.8688', '151.2093')).toBe('33.8688° S, 151.2093° E')
    expect(describeCoordinates('51.5', '-0.12')).toBe('51.5000° N, 0.1200° W')
    expect(describeCoordinates('91', '0')).toBeNull()
    expect(describeCoordinates('', '0')).toBeNull()
    expect(describeCoordinates('abc', '0')).toBeNull()
  })
})
