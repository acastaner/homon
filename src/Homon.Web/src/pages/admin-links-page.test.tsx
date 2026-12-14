import { describe, expect, it, vi, afterEach } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { AdminLinksPage } from '@/pages/admin-links-page'
import { renderWithProviders } from '@/test/render'
import { stubFetch } from '@/test/fetch'

const threeLinks = {
  '/api/v1/links': {
    body: [
      { id: 'link-1', title: 'NAS', url: 'https://nas.invalid', description: null, createdAt: '', updatedAt: '' },
      { id: 'link-2', title: 'Router', url: 'https://router.invalid', description: null, createdAt: '', updatedAt: '' },
      { id: 'link-3', title: 'Recipes', url: 'https://recipes.invalid', description: null, createdAt: '', updatedAt: '' },
    ],
  },
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AdminLinksPage', () => {
  it('the move button sends the swapped order to PUT /links/order', async () => {
    const calls = stubFetch({ ...threeLinks, '/api/v1/links/order': { status: 204 } })
    const user = userEvent.setup()

    renderWithProviders(<AdminLinksPage />)

    await waitFor(() => expect(screen.getByText('NAS')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Move NAS down' }))

    await waitFor(() =>
      expect(calls.some((call) => call.path === '/api/v1/links/order' && call.init?.method === 'PUT')).toBe(true),
    )

    const orderCall = calls.find((call) => call.path === '/api/v1/links/order')
    expect(JSON.parse(String(orderCall?.init?.body))).toEqual({
      linkIds: ['link-2', 'link-1', 'link-3'],
    })
  })

  it('the add-link form posts the trimmed field values', async () => {
    const calls = stubFetch({ '/api/v1/links': { body: [] } })
    const user = userEvent.setup()

    renderWithProviders(<AdminLinksPage />)

    await waitFor(() => expect(screen.getByLabelText('Title')).toBeInTheDocument())

    await user.type(screen.getByLabelText('Title'), '  NAS  ')
    await user.type(screen.getByLabelText('URL'), 'https://nas.invalid')
    await user.type(screen.getByLabelText('Description'), '  Storage box  ')
    await user.click(screen.getByRole('button', { name: 'Add link' }))

    await waitFor(() =>
      expect(calls.some((call) => call.path === '/api/v1/links' && call.init?.method === 'POST')).toBe(true),
    )

    const post = calls.find((call) => call.path === '/api/v1/links' && call.init?.method === 'POST')
    expect(JSON.parse(String(post?.init?.body))).toEqual({
      title: 'NAS',
      url: 'https://nas.invalid',
      description: 'Storage box',
    })
  })

  it('Delete asks first: nothing is sent until Confirm delete', async () => {
    const calls = stubFetch({ ...threeLinks, '/api/v1/links/link-1': { status: 204 } })
    const user = userEvent.setup()

    renderWithProviders(<AdminLinksPage />)

    await waitFor(() => expect(screen.getByText('NAS')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Delete NAS' }))

    expect(calls.some((call) => call.init?.method === 'DELETE')).toBe(false)

    await user.click(screen.getByRole('button', { name: 'Confirm delete NAS' }))

    await waitFor(() =>
      expect(calls.some((call) => call.path === '/api/v1/links/link-1' && call.init?.method === 'DELETE')).toBe(true),
    )
  })

  it('Edit opens the form inside the row, and Cancel brings back the add form', async () => {
    stubFetch(threeLinks)
    const user = userEvent.setup()

    renderWithProviders(<AdminLinksPage />)

    await waitFor(() => expect(screen.getByText('NAS')).toBeInTheDocument())
    // Folded while there are links to list (critique F27); New link opens it.
    expect(screen.queryByRole('form', { name: 'New link' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'New link' }))
    expect(screen.getByRole('form', { name: 'New link' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Edit NAS' }))

    const row = screen.getAllByRole('listitem')[0]

    expect(within(row).getByRole('form', { name: 'Edit NAS' })).toBeInTheDocument()
    expect(screen.getAllByRole('form')).toHaveLength(1)
    expect(screen.queryByRole('form', { name: 'New link' })).not.toBeInTheDocument()

    await user.click(within(row).getByRole('button', { name: 'Cancel' }))

    expect(screen.getByRole('form', { name: 'New link' })).toBeInTheDocument()
    expect(screen.getAllByRole('form')).toHaveLength(1)
  })

  it('the position select sends the order with the link moved straight there', async () => {
    const calls = stubFetch({ ...threeLinks, '/api/v1/links/order': { status: 204 } })
    const user = userEvent.setup()

    renderWithProviders(<AdminLinksPage />)

    await waitFor(() => expect(screen.getByText('Recipes')).toBeInTheDocument())
    await user.selectOptions(screen.getByRole('combobox', { name: 'Position of Recipes' }), '01')

    await waitFor(() => expect(calls.some((call) => call.path === '/api/v1/links/order')).toBe(true))
    const orderCall = calls.find((call) => call.path === '/api/v1/links/order')
    expect(JSON.parse(String(orderCall?.init?.body))).toEqual({ linkIds: ['link-3', 'link-1', 'link-2'] })
  })

  it('Undo after a delete adds the link back and returns it to its old place', async () => {
    const calls = stubFetch({
      ...threeLinks,
      'DELETE /api/v1/links/link-2': { status: 204 },
      'POST /api/v1/links': {
        body: { id: 'link-4', title: 'Router', url: 'https://router.invalid', description: null, createdAt: '', updatedAt: '' },
      },
      '/api/v1/links/order': { status: 204 },
    })
    const user = userEvent.setup()

    renderWithProviders(<AdminLinksPage />)

    await waitFor(() => expect(screen.getByText('Router')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Delete Router' }))
    expect(screen.getByText('Delete Router? It leaves the dashboard at once.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirm delete Router' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Deleted Router.')
    await user.click(screen.getByRole('button', { name: 'Undo' }))

    await waitFor(() => expect(calls.some((call) => call.path === '/api/v1/links/order')).toBe(true))
    const post = calls.find((call) => call.path === '/api/v1/links' && call.init?.method === 'POST')
    expect(JSON.parse(String(post?.init?.body))).toEqual({ title: 'Router', url: 'https://router.invalid', description: '' })
    const orderCall = calls.find((call) => call.path === '/api/v1/links/order')
    // The fixture list still holds link-2 (the stub does not forget it), so the order is built
    // from the list without the deleted id, with the new one at index 1.
    expect(JSON.parse(String(orderCall?.init?.body))).toEqual({ linkIds: ['link-1', 'link-4', 'link-3'] })
  })
})
