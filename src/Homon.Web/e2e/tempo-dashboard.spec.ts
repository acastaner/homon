import { expect, test } from '@playwright/test'

import { expectNoHorizontalOverflow } from './helpers'

/**
 * The dashboard's Tempo section (factory job f003, #30), seam 6 of the parent spec #28. The API runs
 * with `Tempo__Provider=Fake` (playwright.config.ts): today is always Blue, and tomorrow is Red from
 * 10:30 Paris and "not announced yet" before, so every assertion on tomorrow accepts either — the
 * gate can run at any hour.
 *
 * The module is switched on in `beforeEach` and OFF in `afterEach`, which runs after a failure too:
 * the e2e database is shared by the whole run and e2e/dashboard-groups.spec.ts asserts the exact
 * list of level-2 headings on `/`, which a Tempo section left behind would break.
 */
test.describe('dashboard Tempo, module on', () => {
  test.beforeEach(async ({ request }) => {
    // Switching on runs a fetch before it answers (TempoEndpoints.cs), so `/` has data at once.
    const response = await request.put('/api/v1/tempo/settings', { data: { isEnabled: true, alertColours: [] } })
    expect(response.ok()).toBe(true)
  })

  test.afterEach(async ({ request }) => {
    await request.put('/api/v1/tempo/settings', { data: { isEnabled: false, alertColours: [] } })
  })

  test('AC-25: shows today Blue and tomorrow Red or not announced yet', async ({ page }) => {
    await page.goto('/')

    const tempo = page.getByRole('region', { name: 'Tempo' })

    await expect(tempo.getByText('Today', { exact: true })).toBeVisible()
    await expect(tempo.getByText('Blue', { exact: true })).toBeVisible()
    await expect(tempo.getByText('Tomorrow', { exact: true })).toBeVisible()
    await expect(tempo.getByText(/^(Red|Not announced yet)$/)).toBeVisible()
    await expect(tempo.getByText('Paris time')).toBeVisible()
  })

  test('AC-27: the section fits the viewport with no horizontal overflow', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('region', { name: 'Tempo' }).getByText('Today', { exact: true })).toBeVisible()

    await expectNoHorizontalOverflow(page)
  })

  test('AC-26: switching the module off removes the section', async ({ page, request }) => {
    await page.goto('/')
    await expect(page.getByRole('region', { name: 'Tempo' })).toBeVisible()

    await request.put('/api/v1/tempo/settings', { data: { isEnabled: false, alertColours: [] } })
    // Wait for the answer itself: asserting absence before it arrives would pass vacuously.
    const answered = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/v1/tempo')
    await page.reload()
    expect((await answered).status()).toBe(204)

    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Tempo' })).toHaveCount(0)
  })
})
