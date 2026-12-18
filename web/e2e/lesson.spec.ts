import { EVENING, MORNING } from './fixtures.ts'
import { flag, seekTo, selectedText, sentence, word } from './reader.ts'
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

test('playback leaves a fully visible next sentence where the reader put it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 350 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const root = page.locator('[data-scroll-root]')
  await word(page, 'usually').click()
  await page.keyboard.press('Space')
  await sentence(page, 'I usually').evaluate((el) =>
    el.scrollIntoView({ block: 'center' }),
  )
  const before = await root.evaluate((el) => el.scrollTop)
  expect(before).toBeGreaterThan(0)
  await expect(sentence(page, 'Then I drag')).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Space')
  await expect(
    sentence(page, 'Then I drag').locator('[data-current]'),
  ).toHaveCount(1)
  await page.keyboard.press('Space')
  expect(await root.evaluate((el) => el.scrollTop)).toBe(before)
})

test('an offscreen sentence moves near the top and stays there', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 320 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  // Leave room to scroll past the last sentence of the short fixture.
  await page.addStyleTag({ content: 'article { padding-bottom: 500px }' })
  await word(page, 'alarm').click()
  await page.keyboard.press('Space')
  const last = sentence(page, 'Breakfast')
  await expect(last).not.toBeInViewport()
  await seekTo(page, 'coffee')
  const offset = () =>
    last.evaluate(
      (el) =>
        el.getBoundingClientRect().top -
        el.closest('[data-scroll-root]')!.getBoundingClientRect().top,
    )
  await expect.poll(async () => Math.round(await offset())).toBe(24)
  await seekTo(page, 'toast')
  expect(Math.round(await offset())).toBe(24)
})

test('playback follows words when one sentence is taller than the reader', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 320 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await word(page, 'alarm').click()
  await page.keyboard.press('Space')
  await page.addStyleTag({
    content:
      '[data-start] { display: inline-block; width: 100%; height: 70px }',
  })
  await seekTo(page, 'goes')
  await expect(word(page, 'goes')).toBeInViewport({ ratio: 1 })
  await expect(word(page, 'thirty')).not.toBeInViewport()
  await seekTo(page, 'thirty')
  await expect(word(page, 'thirty')).toBeInViewport({ ratio: 1 })
})

test('the text stays put while the AB button waits for a sentence', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 320 })
  const scroller = page.locator('[data-scroll-root]')
  const scrolled = () => scroller.evaluate((el) => el.scrollTop)
  await word(page, 'alarm').click()
  await page.keyboard.press(' ')

  await page.getByRole('button', { name: 'Choose A–B loop' }).click()
  // Let the scroll to the clicked word finish.
  await page.waitForTimeout(800)
  const before = await scrolled()
  await seekTo(page, 'coffee')
  await page.waitForTimeout(500)
  expect(await scrolled()).toBe(before)

  await page.keyboard.press('Escape')
  await seekTo(page, 'toast')
  await expect.poll(scrolled).toBeGreaterThan(before)
})

test('the text fades at its edges only where more is hidden', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 280 })
  const scroller = page.locator('[data-scroll-root]')
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion })
    await scroller.evaluate((el) => el.scrollTo(0, 0))
    await expect(scroller).toHaveCSS('mask-position', '0px 100%, 0px 100%')
    await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await expect(scroller).toHaveCSS('mask-position', '0px 0px, 0px 0%')
  }

  // The sidebar lists only two lessons, so it has nothing to scroll.
  await page.setViewportSize({ width: 1280, height: 720 })
  await expect(
    page
      .getByRole('complementary', { name: 'Navigation' })
      .locator('.scroll-fade:visible'),
  ).toHaveCSS('mask-position', '0px 100%, 0px 0px')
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
  for (const text of ['teeth', 'brush']) {
    await seekTo(page, text)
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

test('another device restores A–B independently of the playhead and syncs an outside click', async ({
  page,
  browser,
  backend,
}) => {
  await page.getByRole('button', { name: 'Choose A–B loop' }).click()
  await word(page, 'snooze').click()
  await word(page, 'teeth').click()
  await page.keyboard.press(' ')
  await expect
    .poll(() => backend.progress.loops[MORNING.id]?.range)
    .toEqual({
      firstMs: MORNING.lesson.sentences[2].start,
      lastMs: MORNING.lesson.sentences[4].start,
    })

  // An independent position update outside the loop must neither seek to A nor exit.
  backend.progress = {
    ...backend.progress,
    lessons: {
      [MORNING.id]: { ms: MORNING.lesson.sentences[1].start!, at: Date.now() },
    },
  }
  const phone = await browser.newPage()
  try {
    await backend.install(phone)
    await phone.goto(page.url())
    await expect(flag(phone, 'I usually', 'A')).toBeVisible()
    await expect(flag(phone, 'I brush my teeth', 'B')).toBeVisible()
    await expect(
      sentence(phone, 'My alarm').locator('[data-current]'),
    ).toHaveCount(1)
    await expect(phone.locator('audio')).toHaveJSProperty('paused', true)
    await word(phone, 'coffee').click()
    await expect
      .poll(() => backend.progress.loops[MORNING.id]?.range)
      .toBeNull()
  } finally {
    await phone.close()
  }
  await page.reload()
  await expect(
    sentence(page, 'Breakfast').locator('[data-current]'),
  ).toHaveCount(1)
  await expect(flag(page, 'I usually', 'A')).toBeHidden()
})

test('reload keeps a one-sentence A–B range until explicit exit', async ({
  page,
  backend,
}) => {
  await word(page, 'brush').click()
  await page.keyboard.press(' ')
  await page.keyboard.press('a')
  await page.keyboard.press('b')
  await page.reload()
  const exit = page.getByRole('button', { name: 'Exit A–B loop' })
  await expect(exit).toBeVisible()
  await exit.click()
  await expect.poll(() => backend.progress.loops[MORNING.id]?.range).toBeNull()
  await page.reload()
  await expect(
    page.getByRole('button', { name: 'Choose A–B loop' }),
  ).toBeVisible()
})

test('course navigation restores each range and checks for remote exits', async ({
  page,
  backend,
}) => {
  const open = async (title: string) => {
    await page
      .getByRole('navigation', { name: 'Lessons' })
      .getByRole('link', { name: new RegExp(title) })
      .click()
    await expect(
      page.getByRole('heading', { level: 1, name: title }),
    ).toBeVisible()
  }
  await page.getByRole('button', { name: 'Choose A–B loop' }).click()
  await word(page, 'alarm').click()
  await word(page, 'teeth').click()
  await page.keyboard.press(' ')
  await expect
    .poll(() => backend.progress.loops[MORNING.id]?.range)
    .toBeTruthy()
  await open(EVENING.title)
  await expect(
    page.getByRole('button', { name: 'Choose A–B loop' }),
  ).toBeVisible()
  await open(MORNING.title)
  await expect(flag(page, 'My alarm', 'A')).toBeVisible()
  await open(EVENING.title)
  backend.progress = {
    ...backend.progress,
    loops: { [MORNING.id]: { range: null, at: Date.now() } },
  }
  const synced = page.waitForResponse('**/api/progress')
  await open(MORNING.title)
  await synced
  await expect(
    page.getByRole('button', { name: 'Choose A–B loop' }),
  ).toBeVisible()
})
