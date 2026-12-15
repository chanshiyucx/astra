import { EVENING, MORNING } from './fixtures.ts'
import { expect, test } from './test.ts'

test('a new reader starts with the first lesson', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Start the first lesson' }).click()
  await expect(page).toHaveURL(`/lessons/${MORNING.id}`)
  await expect(
    page.getByRole('heading', { level: 1, name: MORNING.title }),
  ).toBeVisible()
})

test('a returning reader resumes the last lesson', async ({
  page,
  backend,
}) => {
  backend.progress = {
    lesson: { id: EVENING.id, at: 1 },
    loops: {},
    lessons: {},
    favorites: null,
  }
  await page.goto('/')
  await expect(page).toHaveURL(`/lessons/${EVENING.id}`)
})

test('the sidebar opens another lesson', async ({ page }) => {
  await page.goto(`/lessons/${MORNING.id}`)
  await page
    .getByRole('navigation', { name: 'Lessons' })
    .getByRole('link', { name: new RegExp(EVENING.title) })
    .click()
  await expect(page).toHaveURL(`/lessons/${EVENING.id}`)
  await expect(
    page.getByRole('heading', { level: 1, name: EVENING.title }),
  ).toBeVisible()
})

test('the theme toggle switches between light and dark', async ({ page }) => {
  await page.goto('/')
  const html = page.locator('html')
  await expect(html).toHaveAttribute('data-theme', 'light')
  await page.getByRole('button', { name: 'Switch theme' }).first().click()
  await expect(html).toHaveAttribute('data-theme', 'dark')
})

test('the sidebar collapses, stays collapsed before hydration, and expands again', async ({
  page,
}) => {
  await page.goto(`/lessons/${MORNING.id}`)
  const sidebar = page.getByRole('complementary', { name: 'Navigation' })
  const hide = sidebar.getByRole('button', { name: 'Hide sidebar' })
  const show = page.getByRole('button', { name: 'Show sidebar' })

  await expect(sidebar).toBeVisible()
  await expect(show).toBeHidden()
  await hide.click()
  await expect(sidebar).toBeHidden()
  await expect(show).toBeVisible()

  // Without the app's JavaScript only the head script can apply the saved state.
  await page.route(/\/_next\/static\/.+\.js/, (route) => route.abort())
  await page.reload()
  await expect(sidebar).toBeHidden()
  await expect(show).toBeVisible()

  await page.unrouteAll()
  await page.reload()
  await show.click()
  await expect(sidebar).toBeVisible()
  await expect(show).toBeHidden()
})

test('the sidebar shortcut keeps keyboard focus in place', async ({ page }) => {
  await page.goto(`/lessons/${MORNING.id}`)
  const sidebar = page.getByRole('complementary', { name: 'Navigation' })
  const hide = sidebar.getByRole('button', { name: 'Hide sidebar' })
  const show = page.getByRole('button', { name: 'Show sidebar' })

  await hide.focus()
  await page.keyboard.press('ControlOrMeta+B')
  await expect(sidebar).toBeHidden()
  await expect(show).toBeFocused()

  await page.keyboard.press('Enter')
  await expect(sidebar).toBeVisible()
  await expect(hide).toBeFocused()
})

test('clicking the sidebar toggles leaves Space to the player', async ({
  page,
}) => {
  await page.goto(`/lessons/${MORNING.id}`)
  const sidebar = page.getByRole('complementary', { name: 'Navigation' })
  const play = page.getByRole('button', { name: 'Play', exact: true })
  const pause = page.getByRole('button', { name: 'Pause', exact: true })

  await sidebar.getByRole('button', { name: 'Hide sidebar' }).click()
  await page.keyboard.press(' ')
  await expect(pause).toBeVisible()
  await expect(sidebar).toBeHidden()

  await page.getByRole('button', { name: 'Show sidebar' }).click()
  await page.keyboard.press(' ')
  await expect(play).toBeVisible()
  await expect(sidebar).toBeVisible()
})

test('clicking Favorites or Lessons leaves Z to the reader', async ({
  page,
  backend,
}) => {
  const { id: sentence, text } = MORNING.lesson.sentences[1]
  backend.favorites = {
    schema: 1,
    lessons: {
      [MORNING.id]: [{ sentence, text, at: new Date().toISOString() }],
    },
  }
  await page.goto(`/lessons/${MORNING.id}`)
  const exit = page.getByRole('button', { name: 'Exit immersive mode' })
  for (const name of ['Favorites', 'Lessons']) {
    const tab = page.getByRole('link', { name: new RegExp('^' + name) })
    await tab.click()
    await expect(tab).toHaveAttribute('aria-current', 'page')
    await expect(
      page.getByRole('button', { name: 'Play', exact: true }),
    ).toBeVisible()
    await page.keyboard.press('z')
    await expect(exit).toBeAttached()
    await page.keyboard.press('Escape')
    await expect(exit).not.toBeAttached()
  }
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true })

  test('the menu opens and closes the sidebar', async ({ page }) => {
    await page.goto(`/lessons/${MORNING.id}`)
    const close = page
      .getByRole('complementary', { name: 'Navigation' })
      .getByRole('button', { name: 'Close navigation' })
    await expect(close).toBeHidden()
    await page.getByRole('button', { name: 'Open navigation' }).click()
    await expect(close).toBeVisible()
    await close.click()
    await expect(close).toBeHidden()
  })

  test('a collapse saved on desktop leaves the menu working', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem('astra.sidebar', 'collapsed')
    })
    await page.goto(`/lessons/${MORNING.id}`)
    await expect(
      page.getByRole('button', { name: 'Show sidebar' }),
    ).toBeHidden()
    await page.getByRole('button', { name: 'Open navigation' }).click()
    await expect(
      page.getByRole('complementary', { name: 'Navigation' }),
    ).toBeVisible()
  })
})
