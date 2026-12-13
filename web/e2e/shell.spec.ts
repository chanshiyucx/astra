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
})
