import { favoriteGroupId } from '../lib/favorites/playlist.ts'
import { audioUrl, MORNING } from './fixtures.ts'
import { flag, listenFor, sentence, word } from './reader.ts'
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

test('opening favorites directly loads counts and tracks together', async ({
  page,
  backend,
}) => {
  backend.favorites = {
    schema: 1,
    lessons: {
      [MORNING.id]: [
        { sentence: brush.id, text: brush.text, at: new Date().toISOString() },
      ],
    },
  }
  await page.goto('/favorites')
  await expect(
    page.locator(`#${favoriteGroupId(MORNING.id)}`).getByText(brush.text),
  ).toBeVisible()
  expect(
    backend.sent('GET', '/api/favorites').map((call) => call.path),
  ).toEqual(['/api/favorites/sentences'])

  // A second visit must refresh even if no local toggle occurred.
  await page.getByRole('link', { name: new RegExp(MORNING.title) }).click()
  await expect(page).toHaveURL(`/lessons/${MORNING.id}`)
  backend.favorites = { schema: 1, lessons: {} }
  await page.getByRole('link', { name: 'Favorites' }).click()
  await expect(page.getByText(/No favorites yet/)).toBeVisible()
  expect(backend.sent('GET', '/api/favorites/sentences')).toHaveLength(2)
})

test('returning to the restored favorite scrolls it back into view', async ({
  page,
  backend,
}) => {
  // A lead-in before the first word restores the initial no-word position on Previous.
  const sentences = [
    { ...brush, start: brush.start! - 200 },
    MORNING.lesson.sentences[5],
  ]
  const at = new Date().toISOString()
  backend.favorites = {
    schema: 1,
    lessons: {
      [MORNING.id]: sentences.map(({ id, text }) => ({
        sentence: id,
        text,
        at,
      })),
    },
  }
  const groups = [
    {
      id: MORNING.id,
      number: null,
      title: MORNING.title,
      audio: audioUrl(MORNING),
      sentences,
    },
  ]
  await page.route('**/api/favorites/sentences', (route) =>
    route.fulfill({ json: { favorites: backend.favorites, groups } }),
  )
  await page.goto(`/lessons/${MORNING.id}`)
  await page.getByRole('link', { name: 'Favorites' }).click()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addStyleTag({ content: '[data-row="1"] { margin-top: 110vh }' })
  const current = page.locator('[data-current]')
  await expect(current).toHaveText('I')
  await page.getByRole('button', { name: 'Next sentence' }).click()
  await expect(current).toHaveText('Breakfast')
  await expect(current).toBeInViewport()
  await page.getByRole('button', { name: 'Previous sentence' }).click()
  await expect(current).toHaveText('I')
  await expect(current).toBeInViewport()
})

test('automatic playback keeps the list still while picking a loop', async ({
  page,
  backend,
}) => {
  const at = new Date().toISOString()
  backend.favorites = {
    schema: 1,
    lessons: {
      [MORNING.id]: MORNING.lesson.sentences
        .slice(1, 3)
        .map(({ id, text }) => ({ sentence: id, text, at })),
    },
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/favorites')
  await page.addStyleTag({ content: '[data-row="1"] { margin-top: 110vh }' })
  await word(page, 'thirty').click()
  await page.getByRole('button', { name: 'Choose A–B loop' }).click()
  const next = sentence(page, 'I usually')
  await expect(next.locator('[data-current]')).toHaveCount(1)
  await listenFor(page, 500)
  await expect(next).not.toBeInViewport()
  await page.keyboard.press('Escape')
  await expect(next).toBeInViewport()
})

test('the AB button loops the next two favorites clicked', async ({
  page,
  backend,
}) => {
  const at = new Date().toISOString()
  const texts = ['My alarm', 'I usually', 'I brush my teeth']
  backend.favorites = {
    schema: 1,
    lessons: {
      [MORNING.id]: MORNING.lesson.sentences
        .filter((s) => texts.some((text) => s.text.startsWith(text)))
        .map(({ id, text }) => ({ sentence: id, text, at })),
    },
  }
  await page.goto('/favorites')
  await page.getByRole('button', { name: 'Choose A–B loop' }).click()
  await word(page, 'snooze').click()
  await expect(flag(page, 'I usually', 'A')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible()
  await word(page, 'teeth').click()
  await expect(flag(page, 'I brush', 'B')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
  await expect(
    sentence(page, 'I usually').locator('[data-current]'),
  ).toHaveCount(1)
})

test('a playlist failure keeps the retry button available', async ({
  page,
}) => {
  let attempts = 0
  await page.route('**/api/favorites/sentences', (route) => {
    attempts++
    return route.fulfill({ status: 502 })
  })
  await page.goto('/favorites')
  const retry = page.getByRole('button', { name: 'Try again' })
  await expect(retry).toBeVisible()
  expect(attempts).toBe(1)
  await page.unroute('**/api/favorites/sentences')
  await retry.click()
  await expect(page.getByText(/No favorites yet/)).toBeVisible()
})

test('revisiting after a failure clears the error and pauses count retries', async ({
  page,
}) => {
  let counts = 0
  await page.route('**/api/favorites', (route) => {
    counts++
    return route.fulfill({ status: 502 })
  })
  const release = Promise.withResolvers<void>()
  let playlists = 0
  await page.route('**/api/favorites/sentences', async (route) => {
    playlists++
    if (playlists === 1) return route.fulfill({ status: 502 })
    await release.promise
    await route.fallback()
  })
  await page.goto('/favorites')
  const retry = page.getByRole('button', { name: 'Try again' })
  await expect(retry).toBeVisible()
  await expect.poll(() => counts).toBe(1)
  await page.locator('a[href="/stats"]').first().click()
  await expect(page).toHaveURL('/stats')
  await page.getByRole('link', { name: 'Favorites' }).click()
  await expect.poll(() => playlists).toBe(2)
  try {
    expect(await retry.isVisible()).toBe(false)
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
  } finally {
    release.resolve()
  }
  await expect(page.getByText(/No favorites yet/)).toBeVisible()
  expect(counts).toBe(1)
  expect(playlists).toBe(2)
})

test('the 101st favorite lesson still shows its saved explanation', async ({
  page,
  backend,
}) => {
  const entry = backend.explain(MORNING.id, brush.id)
  backend.explanations[MORNING.id] = { schema: 1, items: [entry] }
  const ids = [
    ...Array.from({ length: 100 }, (_, i) => 'lesson-' + i),
    MORNING.id,
  ]
  const groups = ids.map((id) => ({
    id,
    number: null,
    title: id,
    audio: audioUrl(MORNING),
    sentences: [brush],
  }))
  const favorite = { sentence: brush.id, text: brush.text, at: entry.at }
  const favorites = {
    schema: 1,
    lessons: Object.fromEntries(ids.map((id) => [id, [favorite]])),
  }
  await page.route('**/api/favorites/sentences', (route) =>
    route.fulfill({ json: { favorites, groups } }),
  )
  await page.goto('/favorites')
  const last = page.locator(`#${favoriteGroupId(MORNING.id)}`)
  await last.getByRole('button', { name: 'Show explanation' }).click()
  await expect(last).toContainText(entry.result.translation)
  expect(backend.sent('GET', '/api/explain')).toHaveLength(2)
  await last.locator('.explain-panel').click({ position: { x: 10, y: 15 } })
  await page.keyboard.press('Enter')
  await expect(page.locator('audio')).toHaveJSProperty('paused', true)
})
