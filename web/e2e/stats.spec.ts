import { localDay, type StatsDelta } from '../lib/stats/model.ts'
import { MORNING } from './fixtures.ts'
import { listenFor, word } from './reader.ts'
import { expect, test } from './test.ts'

test('stats show the synced listening time', async ({ page, backend }) => {
  backend.stats = {
    schema: 1,
    days: {
      [localDay(new Date())]: { ms: 25 * 60_000, hours: { 9: 25 * 60_000 } },
    },
    lessons: { [MORNING.id]: { ms: 25 * 60_000 } },
    applied: [],
  }
  await page.goto('/stats')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Stats' }),
  ).toBeVisible()
  const total = page
    .getByText('Total time', { exact: true })
    .locator('xpath=ancestor::div[1]')
  await expect(total).toContainText(/25\s*min/)
})

test('listening is recorded and uploaded', async ({ page, backend }) => {
  await page.goto(`/lessons/${MORNING.id}`)
  await word(page, 'alarm').click()
  await listenFor(page, 1500)
  await page.keyboard.press(' ')

  await page.locator('a[href="/stats"]').click()
  await expect(page).toHaveURL('/stats')
  await expect
    .poll(() => {
      const uploads = backend.sent('POST', '/api/stats')
      return uploads.reduce(
        (ms, { body }) =>
          ms + ((body as StatsDelta).lessons[MORNING.id]?.ms ?? 0),
        0,
      )
    })
    .toBeGreaterThan(1000)
})

test('listening is counted once with several tabs open', async ({
  page,
  context,
  backend,
}) => {
  await page.goto(`/lessons/${MORNING.id}`)
  await word(page, 'alarm').click()
  await listenFor(page, 1500)
  await page.keyboard.press(' ')
  const recorded = () =>
    page.evaluate((lesson) => {
      let ms = 0
      for (const [key, value] of Object.entries(localStorage)) {
        if (!key.startsWith('astra.stats:')) continue
        ms += JSON.parse(value).state.pending.lessons[lesson]?.ms ?? 0
      }
      return ms
    }, MORNING.id)
  await expect.poll(recorded).toBeGreaterThan(1000)
  const heard = await recorded()

  // A second tab leaves the queue of the first one alone.
  const second = await context.newPage()
  await backend.install(second)
  await second.goto('/stats')
  await expect(second.getByRole('button', { name: 'Synced' })).toBeVisible()
  expect(backend.stats.lessons[MORNING.id]?.ms ?? 0).toBe(0)
  expect(await recorded()).toBe(heard)

  // Once the first one is gone, the next page load uploads it.
  await page.close({ runBeforeUnload: false })
  await second.reload()
  await expect
    .poll(() => backend.stats.lessons[MORNING.id]?.ms ?? 0)
    .toBe(heard)
  await expect(second.getByRole('button', { name: 'Synced' })).toBeVisible()
  expect(backend.stats.lessons[MORNING.id].ms).toBe(heard)
})

test('the calendar supports month selection, day navigation and reset', async ({
  page,
}) => {
  await page.goto('/stats')
  const months = page.getByRole('group', { name: /Listening by month/ })
  await months.getByRole('button').first().click()
  const calendar = page.getByRole('group', { name: /Listening each day/ })
  const first = calendar.locator('[data-day="0"]')
  await expect(first).toHaveAttribute('tabindex', '0')
  await first.press('ArrowRight')
  const next = calendar.locator('[data-day="7"]')
  await expect(next).toBeFocused()
  await expect(next).toHaveAttribute('aria-pressed', 'true')
  await next.press('Escape')
  await expect(calendar.locator('[aria-current="date"]')).toHaveAttribute(
    'tabindex',
    '0',
  )
  await expect(months.getByRole('button').first()).toHaveAttribute(
    'aria-pressed',
    'false',
  )
})
