import { favoriteGroupId } from '../lib/favorites/playlist.ts'
import { EVENING, MORNING } from './fixtures.ts'
import { explanation, flag, sentence, word } from './reader.ts'
import { expect, test } from './test.ts'

const snooze = MORNING.lesson.sentences[2]

test('a sentence can be explained, reopened and deleted', async ({
  page,
  backend,
}) => {
  await page.goto(`/lessons/${MORNING.id}`)
  await word(page, 'snooze').click({ button: 'right' })
  await page.getByRole('button', { name: 'Explain', exact: true }).click()

  const panel = explanation(page)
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

test('the sentence stays in view when the panel first opens', async ({
  page,
}) => {
  // On a phone the panel takes up to half the reader.
  await page.setViewportSize({ width: 390, height: 640 })
  const last = sentence(page, MORNING.lesson.sentences.at(-1)!.text)
  await page.goto(`/lessons/${MORNING.id}`)
  await last.click({ button: 'right' })
  await page.getByRole('button', { name: 'Explain', exact: true }).click()
  await expect(explanation(page)).toBeVisible()
  await expect(last).toBeInViewport({ ratio: 1 })
})

test('the second press confirms a delete where buttons take no focus', async ({
  page,
  backend,
}) => {
  backend.explanations[MORNING.id] = {
    schema: 1,
    items: [backend.explain(MORNING.id, snooze.id)],
  }
  // Safari's default for a press on a button: blur whatever has the focus.
  await page.addInitScript(() => {
    window.addEventListener('mousedown', (event) => {
      if (event.defaultPrevented) return
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur()
      }
    })
  })
  await page.goto(`/lessons/${MORNING.id}`)
  await page.getByRole('button', { name: 'Show explanation' }).click()
  const panel = explanation(page)
  const confirm = panel.getByRole('button', {
    name: 'Confirm: Delete explanation',
  })

  // Pressing elsewhere still backs out.
  await panel.getByRole('button', { name: 'Delete explanation' }).click()
  await expect(confirm).toBeVisible()
  await panel.getByText(`译文：${snooze.text}`).click()
  await expect(confirm).toBeHidden()

  await panel.getByRole('button', { name: 'Delete explanation' }).click()
  await confirm.click()
  await expect.poll(() => backend.sent('DELETE', '/api/explain').length).toBe(1)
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
  const panel = explanation(page)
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

const both = [MORNING.id, EVENING.id].sort()
const edited = [MORNING.id]
for (const { scenario, failAt, expected } of [
  { scenario: 'no failure', failAt: null, expected: [both, edited] },
  { scenario: 'initial read fails', failAt: 1, expected: [both, both, edited] },
  {
    scenario: 'reconciliation fails',
    failAt: 2,
    expected: [both, edited, edited],
  },
]) {
  test(`only re-read the lesson edited during loading (${scenario})`, async ({
    page,
    backend,
  }) => {
    const entry = backend.explain(MORNING.id, snooze.id)
    const other = backend.explain(EVENING.id, 0)
    for (const [id, item] of [
      [MORNING.id, entry],
      [EVENING.id, other],
    ] as const) {
      backend.explanations[id] = { schema: 1, items: [item] }
    }
    backend.favorite(MORNING.id, [snooze])
    backend.favorite(EVENING.id, [EVENING.lesson.sentences[0]])
    await page.goto(`/lessons/${MORNING.id}`)
    const badge = { name: 'Show explanation' }
    await expect(page.getByRole('button', badge)).toBeVisible()

    // The lesson's cached explanation can be deleted while both groups load.
    const refresh = Promise.withResolvers<void>()
    const started = Promise.withResolvers<void>()
    const reads: string[][] = []
    await page.route('**/api/explain?*', async (route) => {
      const ids = new URL(route.request().url()).searchParams
        .getAll('lesson')
        .sort()
      reads.push(ids)
      if (reads.length === failAt) return route.fulfill({ status: 502 })
      if (ids.length === 1) return route.fallback()
      started.resolve()
      await refresh.promise
      await route.fulfill({
        json: {
          enabled: true,
          lessons: {
            [MORNING.id]: [[entry.sentence, entry]],
            [EVENING.id]: [[other.sentence, other]],
          },
        },
      })
    })
    await page.getByRole('link', { name: 'Favorites' }).click()
    await started.promise
    const mark = page
      .locator('#' + favoriteGroupId(MORNING.id))
      .getByRole('button', badge)
    await mark.click()
    await page.getByRole('button', { name: 'Delete explanation' }).click()
    await page
      .getByRole('button', { name: 'Confirm: Delete explanation' })
      .click()
    await expect(mark).toBeHidden()

    const fresh = page.waitForResponse(
      async (response) =>
        response.ok() &&
        response.url().includes('/api/explain?') &&
        (await response.json()).lessons[MORNING.id]?.length === 0,
    )
    refresh.resolve()
    await fresh
    expect(reads).toEqual(expected)
    await expect(
      page
        .locator('#' + favoriteGroupId(EVENING.id))
        .getByRole('button', badge),
    ).toBeVisible()
    await expect(mark).toBeHidden()
  })
}

test('immersive mode keeps wide-screen explanation navigation clickable', async ({
  page,
  backend,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const items = [1, 2].map((id) => backend.explain(MORNING.id, id))
  backend.explanations[MORNING.id] = { schema: 1, items }
  await page.goto(`/lessons/${MORNING.id}`)
  await page.getByRole('button', { name: 'Show explanation' }).first().click()
  const panel = explanation(page)
  await expect(panel).toContainText(items[0].result.translation)
  await page.keyboard.press('z')
  const exit = page.getByRole('button', { name: 'Exit immersive mode' })
  await expect(exit).toHaveCSS('pointer-events', 'none')
  await page.mouse.move(900, 200)
  await expect(exit).toHaveCSS('opacity', '1')
  await panel.getByRole('button', { name: 'Next explained sentence' }).click()
  await expect(panel).toContainText(items[1].result.translation)
  await panel
    .getByRole('button', { name: 'Previous explained sentence' })
    .click()
  await expect(panel).toContainText(items[0].result.translation)
  await expect(exit).toBeAttached()
})

test('E opens the current favorite and reuses its explanation', async ({
  page,
  backend,
}) => {
  const entry = backend.explain(MORNING.id, snooze.id)
  backend.explanations[MORNING.id] = { schema: 1, items: [entry] }
  backend.favorite(MORNING.id, [snooze])
  await page.goto('/favorites')
  await expect(
    page.getByRole('button', { name: 'Show explanation' }),
  ).toBeVisible()
  await word(page, 'snooze').click()
  await page.keyboard.press(' ')
  await page.keyboard.press('e')
  const card = page.getByText(entry.result.translation)
  await expect(card).toBeVisible()
  expect(backend.sent('POST', '/api/explain')).toHaveLength(0)
  await page.keyboard.press('Escape')
  await expect(card).toBeHidden()
})

test('immersive favorites close the range, explanation and reader mode in order', async ({
  page,
  backend,
}) => {
  const entry = backend.explain(MORNING.id, snooze.id)
  backend.explanations[MORNING.id] = { schema: 1, items: [entry] }
  backend.favorite(MORNING.id, [snooze])
  await page.goto('/favorites')
  const mark = page.getByRole('button', { name: 'Show explanation' })
  await expect(mark).toBeVisible()
  await page.keyboard.press('z')
  await word(page, 'snooze').click()
  await page.keyboard.press(' ')
  await mark.click()
  const card = page.getByText(entry.result.translation)
  await expect(card).toBeVisible()
  await page.keyboard.press('b')
  const end = flag(page, 'I usually', 'B')
  await expect(end).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(end).toBeHidden()
  await expect(card).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(card).toBeHidden()
  const exit = page.getByRole('button', { name: 'Exit immersive mode' })
  await expect(exit).toBeAttached()
  await page.keyboard.press('Escape')
  await expect(exit).not.toBeAttached()
})
