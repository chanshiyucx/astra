import { favoriteGroupId } from '../lib/favorites/playlist.ts'
import { MORNING } from './fixtures.ts'
import { word } from './reader.ts'
import { expect, test } from './test.ts'

const brush = MORNING.lesson.sentences[4]

test('a favorited sentence shows on the favorites page', async ({
  page,
  backend,
}) => {
  await page.goto(`/lessons/${MORNING.id}`)
  await word(page, 'teeth').click({ button: 'right' })
  await page.getByRole('button', { name: 'Favorite', exact: true }).click()

  await expect
    .poll(() => backend.sent('POST', '/api/favorites'))
    .toEqual([
      {
        method: 'POST',
        path: '/api/favorites',
        body: {
          lesson: MORNING.id,
          on: true,
          sentences: [{ sentence: brush.id, text: brush.text }],
        },
      },
    ])

  await page.getByRole('link', { name: 'Favorites' }).click()
  await expect(page).toHaveURL('/favorites')
  await expect(
    page.locator(`#${favoriteGroupId(MORNING.id)}`).getByText(brush.text),
  ).toBeVisible()
})

test('F favorites the current sentence', async ({ page, backend }) => {
  await page.goto(`/lessons/${MORNING.id}`)
  await word(page, 'teeth').click()
  await page.keyboard.press(' ')
  await page.keyboard.press('f')
  await expect
    .poll(() => backend.favorites.lessons[MORNING.id]?.map((f) => f.text))
    .toEqual([brush.text])
})
