import { localDay, type StatsDelta } from '../lib/stats/model.ts'
import { MORNING } from './fixtures.ts'
import { word } from './reader.ts'
import { expect, test } from './test.ts'

test('stats show the synced listening time', async ({ page, backend }) => {
  backend.stats = {
    schema: 1,
    days: {
      [localDay(new Date())]: { ms: 25 * 60_000, hours: { 9: 25 * 60_000 } },
    },
    lessons: { [MORNING.id]: { ms: 25 * 60_000, heard: [], passes: 1 } },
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
  await page.waitForTimeout(1500)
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
