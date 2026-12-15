import { MORNING } from './fixtures.ts'
import { flag, selectedText, sentence, word } from './reader.ts'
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
    page.getByRole('button', { name: 'Cancel A–B loop' }),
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
    page.getByRole('button', { name: 'Choose A–B loop' }),
  ).toBeVisible()
})

test('the AB button loops the next two sentences clicked', async ({ page }) => {
  const choose = page.getByRole('button', { name: 'Choose A–B loop' })
  const audio = page.locator('audio')
  const playhead = () =>
    audio.evaluate((el: HTMLAudioElement) => el.currentTime * 1000)
  const startOf = async (text: string) =>
    Number(await word(page, text).getAttribute('data-start'))
  await word(page, 'alarm').click()
  await page.keyboard.press(' ')
  const before = await playhead()

  // Choosing only marks: the playhead stays where it was.
  await choose.click()
  await expect(page.getByText('Choose the first sentence')).toBeVisible()
  await word(page, 'teeth').click()
  await expect(flag(page, 'I brush my teeth', 'A')).toBeVisible()
  await expect(page.getByText('Choose the last sentence')).toBeVisible()
  expect(await playhead()).toBe(before)
  await expect(audio).toHaveJSProperty('paused', true)

  // The ends can come in either order; the second one starts the loop.
  await word(page, 'snooze').click()
  await expect(flag(page, 'I usually', 'A')).toBeVisible()
  await expect(flag(page, 'I brush my teeth', 'B')).toBeVisible()
  await expect(audio).toHaveJSProperty('paused', false)
  const start = await startOf('usually')
  expect(await playhead()).toBeLessThan(start + 1500)
  expect(await playhead()).toBeGreaterThan(before)
  await page.keyboard.press(' ')

  // Clicks play again once the range is set.
  await word(page, 'drag').click()
  await page.keyboard.press(' ')
  expect(await playhead()).toBeGreaterThan((await startOf('myself')) - 1000)
  await expect(flag(page, 'I usually', 'A')).toBeVisible()
})

test('double-clicking a word picks both ends of a one-sentence loop', async ({
  page,
}) => {
  const target = word(page, 'snooze')
  await page.getByRole('button', { name: 'Choose A–B loop' }).click()
  await target.click({ button: 'right' })
  expect(await selectedText(page)).toBe('')
  await target.dblclick()
  await expect(flag(page, 'I usually', 'B')).toBeVisible()
  await expect(flag(page, 'I usually', 'A')).toBeVisible()
  expect(await selectedText(page)).toBe('')

  await page.keyboard.press('Escape')
  await target.click({ button: 'right' })
  await expect(
    page.getByRole('button', { name: 'Loop', exact: true }),
  ).toBeVisible()
})

test('choosing an A–B loop can be cancelled, or mixed with the A key', async ({
  page,
}) => {
  const choose = page.getByRole('button', { name: 'Choose A–B loop' })
  await choose.click()
  await word(page, 'alarm').click()
  await expect(flag(page, 'My alarm', 'A')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel A–B loop' }).click()
  await expect(flag(page, 'My alarm', 'A')).toBeHidden()

  await choose.click()
  await page.keyboard.press('Escape')
  await expect(choose).toBeVisible()
  await expect(page.getByText('Choose the first sentence')).toBeHidden()

  await word(page, 'alarm').click()
  await page.keyboard.press(' ')
  await page.keyboard.press('a')
  await word(page, 'snooze').click()
  await expect(flag(page, 'My alarm', 'A')).toBeVisible()
  await expect(flag(page, 'I usually', 'B')).toBeVisible()
})

test('the text stays put while the AB button waits for a sentence', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 280 })
  const scroller = page.locator('[data-scroll-root]')
  const scrolled = () => scroller.evaluate((el) => el.scrollTop)
  const moveTo = async (text: string) => {
    const target = word(page, text)
    const ms = Number(await target.getAttribute('data-start'))
    await page.locator('audio').evaluate((el: HTMLAudioElement, ms) => {
      el.currentTime = (ms + 50) / 1000
    }, ms)
    await expect(target).toHaveAttribute('data-current', 'true')
  }
  await word(page, 'alarm').click()
  await page.keyboard.press(' ')

  await page.getByRole('button', { name: 'Choose A–B loop' }).click()
  // Let the scroll to the clicked word finish.
  await page.waitForTimeout(800)
  const before = await scrolled()
  await moveTo('coffee')
  await page.waitForTimeout(500)
  expect(await scrolled()).toBe(before)

  await page.keyboard.press('Escape')
  await moveTo('toast')
  await expect.poll(scrolled).toBeGreaterThan(before)
})

test('Z hides everything but the text, and Escape leaves the loop first', async ({
  page,
}) => {
  const sidebar = page.getByRole('complementary', { name: 'Navigation' })
  const title = page.getByRole('heading', { level: 1, name: MORNING.title })
  const play = page.getByRole('button', { name: 'Play' })
  const exit = page.getByRole('button', { name: 'Exit immersive mode' })

  await page.keyboard.press('z')
  await expect(sidebar).toBeHidden()
  await expect(title).toBeHidden()
  await expect(play).toBeHidden()
  await expect(
    page.getByText('Immersive mode · Z or Esc to exit'),
  ).toBeVisible()

  // The player keys still work without the bar.
  await word(page, 'alarm').click()
  await page.keyboard.press(' ')
  await page.keyboard.press('b')
  await expect(flag(page, 'My alarm', 'B')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(flag(page, 'My alarm', 'B')).toBeHidden()
  await expect(play).toBeHidden()

  await page.keyboard.press('Escape')
  await expect(sidebar).toBeVisible()
  await expect(title).toBeVisible()
  await expect(play).toBeVisible()
  await expect(exit).toBeHidden()

  await page.keyboard.press('z')
  await expect(play).toBeHidden()
  await page.mouse.move(600, 300)
  await exit.click()
  await expect(play).toBeVisible()
})

test('R toggles the sentence loop', async ({ page }) => {
  await word(page, 'alarm').click()
  const loop = page.getByRole('button', { name: 'Loop sentence' })
  await page.keyboard.press('r')
  await expect(loop).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('r')
  await expect(loop).toHaveAttribute('aria-pressed', 'false')
})

test('the highlight follows a seek within the current sentence', async ({
  page,
}) => {
  await word(page, 'brush').click()
  await page.keyboard.press(' ')
  const audio = page.locator('audio')
  for (const text of ['teeth', 'brush']) {
    const target = word(page, text)
    const ms = Number(await target.getAttribute('data-start'))
    await audio.evaluate((el: HTMLAudioElement, ms) => {
      el.currentTime = (ms + 50) / 1000
    }, ms)
    await expect(target).toHaveAttribute('data-current', 'true')
    await expect(page.locator('[data-current]')).toHaveCount(1)
  }
})

test('clicking the transcript leaves vertical scrolling and Enter alone', async ({
  page,
}) => {
  await word(page, 'alarm').click()
  await page.keyboard.press('Space')
  const audio = page.locator('audio')
  await expect(audio).toHaveJSProperty('paused', true)
  const prevented = await page.evaluate(() => {
    const key = new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      bubbles: true,
      cancelable: true,
    })
    document.activeElement?.dispatchEvent(key)
    return key.defaultPrevented
  })
  expect(prevented).toBe(false)
  await page.locator('article .prose').click({ position: { x: 1, y: 2 } })
  await page.keyboard.press('Enter')
  await expect(audio).toHaveJSProperty('paused', true)
})

test('immersive feedback distinguishes a pending A from the active sentence loop', async ({
  page,
}) => {
  await word(page, 'alarm').click()
  await page.keyboard.press(' ')
  await page.keyboard.press('z')
  await page.keyboard.press('r')
  const flash = page.locator('.immersive-flash')
  await expect(flash).toHaveText('Loop sentence')
  await page.keyboard.press('a')
  await expect(flash).toContainText('Press B to set the end')
  await page.keyboard.press('Escape')
  await expect(flash).toContainText('A cleared')
  await page.keyboard.press('Escape')
  await expect(
    page.getByRole('button', { name: 'Loop sentence' }),
  ).toHaveAttribute('aria-pressed', 'true')
})
