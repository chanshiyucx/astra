import { MORNING } from './fixtures.ts'
import { word } from './reader.ts'
import { expect, test } from './test.ts'

const snooze = MORNING.lesson.sentences[2]

test('a sentence can be explained, reopened and deleted', async ({
  page,
  backend,
}) => {
  await page.goto(`/lessons/${MORNING.id}`)
  await word(page, 'snooze').click({ button: 'right' })
  await page.getByRole('button', { name: 'Explain', exact: true }).click()

  const panel = page.getByRole('complementary', {
    name: 'Sentence explanation',
  })
  await expect(panel).toContainText(`译文：${snooze.text}`)
  await expect(panel).toContainText('end up doing sth')

  await panel.getByRole('button', { name: 'Close explanation' }).click()
  await expect(panel).toBeHidden()
  await page.getByRole('button', { name: 'Show explanation' }).click()
  await expect(panel).toBeVisible()

  await panel.getByRole('button', { name: 'Delete explanation' }).click()
  await panel
    .getByRole('button', { name: 'Confirm: Delete explanation' })
    .click()
  await expect(
    page.getByRole('button', { name: 'Show explanation' }),
  ).toBeHidden()
  expect(backend.sent('DELETE', '/api/explain')).toHaveLength(1)
})

test('Explain is hidden when the site has no model', async ({
  page,
  backend,
}) => {
  backend.explainEnabled = false
  await page.goto(`/lessons/${MORNING.id}`)
  await word(page, 'snooze').click({ button: 'right' })
  await expect(
    page.getByRole('button', { name: 'Loop', exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Explain', exact: true }),
  ).toBeHidden()
})

test('Play stops at the sentence end, and outside controls resume', async ({
  page,
}) => {
  const next = MORNING.lesson.sentences[3]
  await page.goto(`/lessons/${MORNING.id}`)
  await word(page, 'snooze').click({ button: 'right' })
  await page.getByRole('button', { name: 'Explain', exact: true }).click()
  const panel = page.getByRole('complementary', {
    name: 'Sentence explanation',
  })
  await panel.getByRole('button', { name: 'Play', exact: true }).click()

  const audio = page.locator('audio')
  const state = () =>
    audio.evaluate((a: HTMLAudioElement) => ({
      paused: a.paused,
      ms: a.currentTime * 1000,
    }))
  await expect
    .poll(async () => (await state()).paused, { timeout: 10_000 })
    .toBe(true)
  expect((await state()).ms).toBeGreaterThanOrEqual(snooze.end!)
  expect((await state()).ms).toBeLessThan(next.start!)

  // Media keys and the system's controls call play() on the element itself.
  await audio.evaluate((a: HTMLAudioElement) => a.play())
  await expect
    .poll(async () => (await state()).ms, { timeout: 5_000 })
    .toBeGreaterThan(next.start!)
  expect((await state()).paused).toBe(false)
})
