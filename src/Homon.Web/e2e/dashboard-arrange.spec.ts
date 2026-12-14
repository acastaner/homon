import { expect, test, type TestInfo } from '@playwright/test'

import { expectNoHorizontalOverflow, expectTappable } from './helpers'

/**
 * Arranging the dashboard's sections, and the empty ungrouped section staying away (plan 019) —
 * seeded through the authenticated API, and always **paused**: the scheduler is live in e2e, so an
 * unpaused probe would mean real ICMP traffic and a nondeterministic status word.
 *
 * Named "Shuffle" / "Shuffle device", which no other spec uses — and deliberately NOT "Arrange",
 * which would collide with this page's own Arrange button under `getByRole('button', { name })`.
 *
 * The natural order differs by viewport: a phone puts Weather straight after Tempo (critique F13),
 * so every expected order is built from `natural(testInfo)` rather than written out twice.
 *
 * `afterEach` removes the seeded group AND `homon-section-order`, and both matter more here than
 * they did for collapse: this file sorts before `layout.spec.ts`, which asserts a bare "Services"
 * heading on `/`, and `dashboard-groups.spec.ts` asserts an exact heading *sequence* — a leaked
 * group or a leaked order would fail one of those somewhere else in the run, where the cause is
 * not obvious from the failure.
 */
const DESKTOP_ORDER = ['Shuffle', 'Links', 'Pages', 'Weather']
const PHONE_ORDER = ['Weather', 'Shuffle', 'Links', 'Pages']

function natural(testInfo: TestInfo): string[] {
  return testInfo.project.name === 'mobile' ? PHONE_ORDER : DESKTOP_ORDER
}

test.describe('arranging dashboard sections', () => {
  let shuffleGroupId: string
  let shuffleProbeId: string

  test.beforeEach(async ({ request }) => {
    const group = await request.post('/api/v1/probe-groups', { data: { name: 'Shuffle' } })
    shuffleGroupId = (await group.json()).id

    const probe = await request.post('/api/v1/probes', {
      data: {
        name: 'Shuffle device',
        host: 'shuffle.invalid',
        kind: 'ping',
        pollIntervalSeconds: 3600,
        failureThreshold: 2,
        groupIds: [shuffleGroupId],
      },
    })
    shuffleProbeId = (await probe.json()).id
    await request.put(`/api/v1/probes/${shuffleProbeId}/pause`, { data: { isPaused: true } })
  })

  test.afterEach(async ({ request, page }) => {
    await request.delete(`/api/v1/probes/${shuffleProbeId}`)
    await request.delete(`/api/v1/probe-groups/${shuffleGroupId}`)
    await page.evaluate(() => {
      window.localStorage.removeItem('homon-section-order')
    })
  })

  test('no ungrouped section when every probe belongs to a group', async ({ page }, testInfo) => {
    await page.goto('/')

    // The only end-to-end cover for plan 019's guard: dashboard-groups.spec.ts cannot provide it,
    // because its beforeEach always seeds an ungrouped probe.
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(natural(testInfo))
    await expect(page.getByRole('heading', { level: 2, name: 'Other' })).toHaveCount(0)
  })

  test('arrange mode reveals the move controls and leaves the headings alone', async ({ page }, testInfo) => {
    await page.goto('/')

    await expect(page.getByRole('button', { name: 'Move Shuffle down' })).toHaveCount(0)

    await page.getByRole('button', { name: 'Reorder sections' }).click()

    await expect(page.getByRole('button', { name: 'Move Weather up' })).toBeVisible()
    // §3.22's markup contract: the move buttons are siblings of the <h2>, so the exact heading text
    // is unchanged in arrange mode.
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(natural(testInfo))

    await page.getByRole('button', { name: 'Done' }).click()

    await expect(page.getByRole('button', { name: 'Move Weather up' })).toHaveCount(0)
  })

  test('moving the last section to the top survives a reload', async ({ page }, testInfo) => {
    const order = natural(testInfo)
    const last = order[order.length - 1]
    const moved = [last, ...order.slice(0, -1)]

    await page.goto('/')

    await page.getByRole('button', { name: 'Reorder sections' }).click()

    // Three presses from the bottom of four sections — the maintainer's own example of what this
    // feature is for. The button disables itself once that section is first, which is the other half of
    // the assertion below.
    for (let press = 0; press < 3; press += 1) {
      await page.getByRole('button', { name: `Move ${last} up` }).click()
    }

    await expect(page.getByRole('heading', { level: 2 })).toHaveText(moved)
    await expect(page.getByRole('button', { name: `Move ${last} up` })).toBeDisabled()

    await page.reload()

    await expect(page.getByRole('heading', { level: 2 })).toHaveText(moved)

    const stored = await page.evaluate(() => window.localStorage.getItem('homon-section-order'))
    expect(stored).toContain(last.toLowerCase())
    expect(stored).toContain(shuffleGroupId)
  })

  test('arrange mode itself does not survive a reload', async ({ page }) => {
    await page.goto('/')

    await page.getByRole('button', { name: 'Reorder sections' }).click()
    await expect(page.getByRole('button', { name: 'Move Weather up' })).toBeVisible()

    await page.reload()

    await expect(page.getByRole('button', { name: 'Reorder sections' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Move Weather up' })).toHaveCount(0)
  })

  test('Reset order restores the natural order and removes the key', async ({ page }, testInfo) => {
    await page.goto('/')

    await page.getByRole('button', { name: 'Reorder sections' }).click()
    const order = natural(testInfo)
    const last = order[order.length - 1]
    await page.getByRole('button', { name: `Move ${last} up` }).click()
    await expect(page.getByRole('heading', { level: 2 })).toHaveText([...order.slice(0, -2), last, order[order.length - 2]])

    await page.getByRole('button', { name: 'Reset order' }).click()

    await expect(page.getByRole('heading', { level: 2 })).toHaveText(natural(testInfo))

    const stored = await page.evaluate(() => window.localStorage.getItem('homon-section-order'))
    expect(stored).toBeNull()
  })

  test('a dashboard in arrange mode still fits and is still tappable', async ({ page }) => {
    await page.goto('/')

    await page.getByRole('button', { name: 'Reorder sections' }).click()

    // The only place the move buttons meet the 40px floor and the Pixel 7 width — they are on
    // screen in this mode and nowhere else, so e2e/refresh.spec.ts cannot reach them. Note
    // expectTappable measures DISABLED buttons too (it filters on width, not on disabled), which
    // is what covers the greyed-out first-up and last-down pair.
    await expectNoHorizontalOverflow(page)
    await expectTappable(page, 'button')
  })
})
