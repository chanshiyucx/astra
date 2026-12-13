import { MORNING } from './fixtures.ts'
import { flag, selectedText, word } from './reader.ts'
import { expect, test } from './test.ts'

const [, first, second] = MORNING.lesson.sentences

test.beforeEach(async ({ page }) => {
  await page.goto(`/lessons/${MORNING.id}`)
})

test('a drag across two sentences snaps to both, whole', async ({ page }) => {
  const from = (await word(page, 'off').boundingBox())!
  const to = (await word(page, 'hitting').boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
    steps: 8,
  })
  await page.mouse.up()

  await expect
    .poll(() => selectedText(page))
    .toBe(`${first.text} ${second.text}`)
  await page.getByRole('button', { name: 'Loop', exact: true }).click()
  await expect(flag(page, 'My alarm', 'A')).toBeVisible()
  await expect(flag(page, 'I usually', 'B')).toBeVisible()
})

test('a right-click selects the whole sentence', async ({ page }) => {
  await word(page, 'snooze').click({ button: 'right' })
  await expect.poll(() => selectedText(page)).toBe(second.text)
  for (const name of ['Loop', 'Favorite', 'Explain']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  }
  await page.keyboard.press('Escape')
  await expect.poll(() => selectedText(page)).toBe('')
})
