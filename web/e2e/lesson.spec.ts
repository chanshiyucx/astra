import { MORNING } from './fixtures.ts'
import { flag, sentence, word } from './reader.ts'
import { expect, test } from './test.ts'

test.beforeEach(async ({ page }) => {
  await page.goto(`/lessons/${MORNING.id}`)
})

test('markers read without their brackets', async ({ page }) => {
  await expect(
    page.getByRole('article').getByText('Start of story', { exact: true }),
  ).toBeVisible()
})

test('clicking a word plays from it, and Space pauses', async ({ page }) => {
  await word(page, 'brush').click()
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
  await page.keyboard.press(' ')
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible()
  await expect(
    sentence(page, 'I brush my teeth').locator('[data-current]'),
  ).toHaveCount(1)
})

test('A and B mark a loop range, and Escape leaves it', async ({ page }) => {
  await word(page, 'alarm').click()
  await page.keyboard.press(' ')

  await page.keyboard.press('a')
  await expect(flag(page, 'My alarm', 'A')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Set loop end B' }),
  ).toBeVisible()

  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('b')
  await expect(flag(page, 'My alarm', 'A')).toBeVisible()
  await expect(flag(page, 'I usually', 'B')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Exit A–B loop' }),
  ).toHaveAttribute('aria-pressed', 'true')

  await page.keyboard.press('Escape')
  await expect(flag(page, 'My alarm', 'A')).toBeHidden()
  await expect(flag(page, 'I usually', 'B')).toBeHidden()
  await expect(
    page.getByRole('button', { name: 'Set loop start A' }),
  ).toBeVisible()
})

test('R toggles the sentence loop', async ({ page }) => {
  await word(page, 'alarm').click()
  const loop = page.getByRole('button', { name: 'Loop sentence' })
  await page.keyboard.press('r')
  await expect(loop).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('r')
  await expect(loop).toHaveAttribute('aria-pressed', 'false')
})
